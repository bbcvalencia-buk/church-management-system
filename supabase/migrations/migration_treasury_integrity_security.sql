-- ============================================================================
-- Migration: Treasury Financial Integrity, Atomic Edits, Period Locking & Audit
-- Filename: migration_treasury_integrity_security.sql
-- Safe to rerun (idempotent where possible). Do NOT drop financial records.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- DIAGNOSTIC SQL (Run manually before applying to inspect identity alignment)
-- ----------------------------------------------------------------------------
-- SELECT ur.id, ur.user_id, ur.member_id, ur.role, m.email
-- FROM public.user_roles ur
-- LEFT JOIN public.members m ON m.id = ur.member_id
-- WHERE ur.user_id IS NULL;
-- ----------------------------------------------------------------------------

-- 1. Expand financial_audit_log action constraint to support RESTORE & PERIOD LOCKS
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'financial_audit_log_action_check'
          AND conrelid = 'public.financial_audit_log'::regclass
    ) THEN
        ALTER TABLE public.financial_audit_log DROP CONSTRAINT financial_audit_log_action_check;
    END IF;

    ALTER TABLE public.financial_audit_log
        ADD CONSTRAINT financial_audit_log_action_check
        CHECK (action IN ('INSERT', 'UPDATE', 'DELETE', 'RESTORE', 'LOCK_PERIOD', 'UNLOCK_PERIOD'));
END $$;

-- 2. Helper to resolve the effective actor UUID (supports service-role via app.current_actor_id)
CREATE OR REPLACE FUNCTION public.get_effective_actor_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    v_setting TEXT;
BEGIN
    v_setting := NULLIF(current_setting('app.current_actor_id', true), '');
    IF v_setting IS NOT NULL THEN
        RETURN v_setting::UUID;
    END IF;
    RETURN auth.uid();
EXCEPTION WHEN OTHERS THEN
    RETURN auth.uid();
END;
$$;

-- 3. Strengthen enforce_period_lock() to cover INSERT, UPDATE, DELETE, RESTORE, and concurrency
CREATE OR REPLACE FUNCTION public.enforce_period_lock()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_check_dates DATE[] := ARRAY[]::DATE[];
    v_date DATE;
    v_year INT;
    v_month INT;
    v_is_locked BOOLEAN;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_check_dates := ARRAY[OLD.transaction_date];
    ELSIF TG_OP = 'INSERT' THEN
        v_check_dates := ARRAY[NEW.transaction_date];
    ELSIF TG_OP = 'UPDATE' THEN
        -- Check both original date and new date (covers moving months & restoring into locked month)
        v_check_dates := ARRAY[OLD.transaction_date, NEW.transaction_date];
    END IF;

    FOREACH v_date IN ARRAY v_check_dates
    LOOP
        IF v_date IS NOT NULL THEN
            v_year := EXTRACT(YEAR FROM v_date)::INT;
            v_month := EXTRACT(MONTH FROM v_date)::INT;

            -- Lock matching period row in SHARE mode to prevent concurrent lock/mutation race
            SELECT EXISTS (
                SELECT 1
                FROM public.financial_period_locks
                WHERE year = v_year
                  AND month = v_month
                  AND unlocked_at IS NULL
                FOR SHARE
            ) INTO v_is_locked;

            IF v_is_locked THEN
                RAISE EXCEPTION 'Period %/% is locked. Contact Church Administrator.', v_year, v_month;
            END IF;
        END IF;
    END LOOP;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_period_lock_trigger ON public.financial_records;
CREATE TRIGGER enforce_period_lock_trigger
    BEFORE INSERT OR UPDATE OR DELETE
    ON public.financial_records
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_period_lock();

-- 4. Update log_financial_change() to use get_effective_actor_id() and log RESTORE
CREATE OR REPLACE FUNCTION public.log_financial_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_actor_id UUID;
    v_changed_keys TEXT[];
    v_action TEXT;
BEGIN
    v_actor_id := public.get_effective_actor_id();

    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.financial_audit_log (action, financial_record_id, member_id, performed_by, after_data)
        VALUES ('INSERT', NEW.id, NEW.member_id, v_actor_id, to_jsonb(NEW));
        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
        SELECT ARRAY(
            SELECT key FROM jsonb_each(to_jsonb(OLD)) o
            FULL OUTER JOIN jsonb_each(to_jsonb(NEW)) n USING (key)
            WHERE o.value IS DISTINCT FROM n.value
        ) INTO v_changed_keys;

        IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
            v_action := 'RESTORE';
        ELSIF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
            v_action := 'DELETE';
        ELSE
            v_action := 'UPDATE';
        END IF;

        INSERT INTO public.financial_audit_log (action, financial_record_id, member_id, performed_by, before_data, after_data, changed_fields)
        VALUES (v_action, NEW.id, NEW.member_id, v_actor_id, to_jsonb(OLD), to_jsonb(NEW), v_changed_keys);
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        INSERT INTO public.financial_audit_log (action, financial_record_id, member_id, performed_by, before_data)
        VALUES ('DELETE', OLD.id, OLD.member_id, v_actor_id, to_jsonb(OLD));
        RETURN OLD;
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS log_financial_change_trigger ON public.financial_records;
CREATE TRIGGER log_financial_change_trigger
    AFTER INSERT OR UPDATE OR DELETE
    ON public.financial_records
    FOR EACH ROW
    EXECUTE FUNCTION public.log_financial_change();

-- 5. Audit trigger for financial_period_locks (LOCK_PERIOD / UNLOCK_PERIOD)
CREATE OR REPLACE FUNCTION public.log_period_lock_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_actor_id UUID;
    v_action TEXT;
BEGIN
    v_actor_id := COALESCE(
        public.get_effective_actor_id(),
        CASE WHEN TG_OP = 'INSERT' THEN NEW.locked_by ELSE NEW.unlocked_by END
    );

    IF TG_OP = 'INSERT' THEN
        v_action := 'LOCK_PERIOD';
        INSERT INTO public.financial_audit_log (
            action, financial_record_id, member_id, performed_by, after_data
        ) VALUES (
            v_action, NEW.id, NEW.id, v_actor_id, to_jsonb(NEW)
        );
        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.unlocked_at IS NULL AND NEW.unlocked_at IS NOT NULL THEN
            v_action := 'UNLOCK_PERIOD';
        ELSE
            v_action := 'LOCK_PERIOD';
        END IF;
        INSERT INTO public.financial_audit_log (
            action, financial_record_id, member_id, performed_by, before_data, after_data
        ) VALUES (
            v_action, NEW.id, NEW.id, v_actor_id, to_jsonb(OLD), to_jsonb(NEW)
        );
        RETURN NEW;
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS log_period_lock_change_trigger ON public.financial_period_locks;
CREATE TRIGGER log_period_lock_change_trigger
    AFTER INSERT OR UPDATE
    ON public.financial_period_locks
    FOR EACH ROW
    EXECUTE FUNCTION public.log_period_lock_change();

-- 6. Atomic RPC for updating a financial transaction (replaces client DELETE + INSERT)
CREATE OR REPLACE FUNCTION public.update_financial_transaction(
    p_member_id UUID,
    p_original_date DATE,
    p_new_date DATE,
    p_records JSONB,
    p_actor_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_has_role BOOLEAN;
    v_existing_count INT;
    v_item JSONB;
    v_type TEXT;
    v_amount NUMERIC;
    v_purpose TEXT;
    v_faith_promise_year INTEGER;
    v_inserted_count INT := 0;
BEGIN
    -- Verify actor has church_administrator or treasurer role by user_id
    SELECT EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = p_actor_id
          AND role IN ('church_administrator', 'treasurer')
    ) INTO v_has_role;

    IF NOT v_has_role THEN
        RAISE EXCEPTION 'Unauthorized: actor does not have treasury permissions.';
    END IF;

    -- Validate input array
    IF p_records IS NULL OR jsonb_typeof(p_records) <> 'array' OR jsonb_array_length(p_records) = 0 THEN
        RAISE EXCEPTION 'At least one valid contribution record is required.';
    END IF;

    -- Set actor context for audit triggers
    PERFORM set_config('app.current_actor_id', p_actor_id::TEXT, true);

    -- Verify active records exist for this member + original date
    SELECT COUNT(*) INTO v_existing_count
    FROM public.financial_records
    WHERE member_id = p_member_id
      AND transaction_date = p_original_date
      AND deleted_at IS NULL;

    IF v_existing_count = 0 THEN
        RAISE EXCEPTION 'No active financial records found for the specified member and date.';
    END IF;

    -- Validate all replacement records before mutating anything
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_records)
    LOOP
        v_type := v_item->>'transaction_type';
        v_amount := (v_item->>'amount')::NUMERIC;

        IF v_type NOT IN ('tithe', 'faith_promise', 'love_gift', 'pledge') THEN
            RAISE EXCEPTION 'Invalid transaction type: %', COALESCE(v_type, 'NULL');
        END IF;

        IF v_amount IS NULL OR v_amount <= 0 THEN
            RAISE EXCEPTION 'Transaction amount must be greater than 0.';
        END IF;
    END LOOP;

    -- Soft-delete existing active records (enforce_period_lock_trigger checks p_original_date)
    UPDATE public.financial_records
    SET deleted_at = NOW(),
        deleted_by = p_actor_id
    WHERE member_id = p_member_id
      AND transaction_date = p_original_date
      AND deleted_at IS NULL;

    -- Insert replacement records (enforce_period_lock_trigger checks p_new_date)
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_records)
    LOOP
        v_type := v_item->>'transaction_type';
        v_amount := (v_item->>'amount')::NUMERIC;
        v_purpose := NULLIF(TRIM(COALESCE(v_item->>'pledge_purpose', '')), '');
        v_faith_promise_year := CASE
            WHEN v_type = 'faith_promise' THEN COALESCE(NULLIF(v_item->>'faith_promise_year', '')::INTEGER, EXTRACT(YEAR FROM COALESCE(p_new_date, p_original_date))::INTEGER)
            ELSE NULL
        END;

        INSERT INTO public.financial_records (
            member_id,
            transaction_date,
            transaction_type,
            amount,
            pledge_purpose,
            faith_promise_year
        ) VALUES (
            p_member_id,
            COALESCE(p_new_date, p_original_date),
            v_type,
            v_amount,
            CASE WHEN v_type = 'pledge' THEN COALESCE(v_purpose, 'Unspecified') ELSE NULL END,
            v_faith_promise_year
        );

        v_inserted_count := v_inserted_count + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'replaced_count', v_existing_count,
        'inserted_count', v_inserted_count
    );
END;
$$;

-- Restrict RPC execution to service_role only
REVOKE ALL ON FUNCTION public.update_financial_transaction(UUID, DATE, DATE, JSONB, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_financial_transaction(UUID, DATE, DATE, JSONB, UUID) FROM anon;
REVOKE ALL ON FUNCTION public.update_financial_transaction(UUID, DATE, DATE, JSONB, UUID) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.update_financial_transaction(UUID, DATE, DATE, JSONB, UUID) TO service_role;

-- ----------------------------------------------------------------------------
-- ROLLBACK INSTRUCTIONS (if needed):
-- DROP FUNCTION IF EXISTS public.update_financial_transaction(UUID, DATE, DATE, JSONB, UUID);
-- DROP TRIGGER IF EXISTS log_period_lock_change_trigger ON public.financial_period_locks;
-- DROP FUNCTION IF EXISTS public.log_period_lock_change();
-- DROP FUNCTION IF EXISTS public.get_effective_actor_id();
-- ----------------------------------------------------------------------------
