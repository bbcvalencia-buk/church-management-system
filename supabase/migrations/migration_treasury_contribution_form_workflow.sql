-- Align duplicate matching with the contribution form: registered member + date.
-- Anonymous contributions are excluded from member-based duplicate warnings.
-- Edits deliberately leave legacy payment/reference/envelope data untouched.

-- Remove the earlier overload that accepted client-provided matching IDs.
DROP FUNCTION IF EXISTS public.create_financial_records_with_duplicate_audit(JSONB, UUID, BOOLEAN, UUID[]);

CREATE OR REPLACE FUNCTION public.create_financial_records_with_duplicate_audit(
    p_records JSONB,
    p_actor_id UUID,
    p_duplicate_override BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_record JSONB;
    v_new_record public.financial_records%ROWTYPE;
    v_created JSONB := '[]'::JSONB;
    v_actual_match_ids UUID[];
    v_member_id UUID;
    v_created_record_ids UUID[] := '{}'::UUID[];
    v_has_role BOOLEAN;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = p_actor_id AND role IN ('church_administrator', 'treasurer')
    ) INTO v_has_role;
    IF NOT v_has_role THEN
        RAISE EXCEPTION 'Unauthorized: actor does not have treasury permissions.';
    END IF;
    IF jsonb_typeof(p_records) <> 'array' OR jsonb_array_length(p_records) = 0 THEN
        RAISE EXCEPTION 'At least one financial record is required.';
    END IF;

    PERFORM set_config('app.current_actor_id', p_actor_id::TEXT, true);
    FOR v_record IN SELECT value FROM jsonb_array_elements(p_records)
    LOOP
        IF COALESCE(v_record->>'transaction_type', '') NOT IN ('tithe', 'faith_promise', 'love_gift', 'pledge')
           OR COALESCE(v_record->>'transaction_date', '') !~ '^\d{4}-\d{2}-\d{2}$'
           OR COALESCE((v_record->>'amount')::NUMERIC, 0) <= 0 THEN
            RAISE EXCEPTION 'Invalid financial transaction fields.';
        END IF;
        IF v_record->>'transaction_type' = 'pledge'
           AND NULLIF(BTRIM(COALESCE(v_record->>'pledge_purpose', '')), '') IS NULL THEN
            RAISE EXCEPTION 'Pledge purpose is required for pledge transactions.';
        END IF;

        v_member_id := NULLIF(v_record->>'member_id', '')::UUID;
        SELECT COALESCE(array_agg(fr.id), '{}'::UUID[])
        INTO v_actual_match_ids
        FROM public.financial_records fr
        WHERE v_member_id IS NOT NULL
          AND fr.member_id = v_member_id
          AND fr.transaction_date = (v_record->>'transaction_date')::DATE
          AND NOT (fr.id = ANY(v_created_record_ids))
          AND fr.deleted_at IS NULL;

        IF COALESCE(array_length(v_actual_match_ids, 1), 0) > 0 AND NOT p_duplicate_override THEN
            RAISE EXCEPTION 'This member already has a contribution for this date. Confirm the duplicate warning to continue.';
        END IF;

        INSERT INTO public.financial_records (
            member_id, transaction_date, transaction_type, amount,
            pledge_purpose, faith_promise_year, notes, description,
            payment_method, reference_number, envelope_number, recorded_by
        ) VALUES (
            v_member_id,
            (v_record->>'transaction_date')::DATE,
            v_record->>'transaction_type',
            (v_record->>'amount')::NUMERIC,
            NULLIF(BTRIM(v_record->>'pledge_purpose'), ''),
            NULLIF(v_record->>'faith_promise_year', '')::INTEGER,
            v_record->>'notes',
            v_record->>'description',
            v_record->>'payment_method',
            v_record->>'reference_number',
            v_record->>'envelope_number',
            p_actor_id
        ) RETURNING * INTO v_new_record;

        v_created_record_ids := array_append(v_created_record_ids, v_new_record.id);
        IF COALESCE(array_length(v_actual_match_ids, 1), 0) > 0 AND p_duplicate_override THEN
            INSERT INTO public.financial_duplicate_override_log (
                financial_record_id, matching_record_ids, recorded_by
            ) VALUES (v_new_record.id, v_actual_match_ids, p_actor_id);
        END IF;
        v_created := v_created || jsonb_build_array(to_jsonb(v_new_record));
    END LOOP;
    RETURN jsonb_build_object('success', TRUE, 'records', v_created);
END;
$$;

-- Replace the prior function signature so the server can pass an explicit audited override.
DROP FUNCTION IF EXISTS public.update_financial_record_by_id(UUID, UUID, DATE, TEXT, NUMERIC, TEXT, UUID);
DROP FUNCTION IF EXISTS public.update_financial_record_by_id(UUID, UUID, DATE, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, UUID);

CREATE OR REPLACE FUNCTION public.update_financial_record_by_id(
    p_record_id UUID,
    p_member_id UUID,
    p_transaction_date DATE,
    p_transaction_type TEXT,
    p_amount NUMERIC,
    p_pledge_purpose TEXT,
    p_payment_method TEXT,
    p_reference_number TEXT,
    p_envelope_number TEXT,
    p_actor_id UUID,
    p_duplicate_override BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_has_role BOOLEAN;
    v_updated public.financial_records%ROWTYPE;
    v_actual_match_ids UUID[];
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = p_actor_id AND role IN ('church_administrator', 'treasurer')
    ) INTO v_has_role;
    IF NOT v_has_role THEN
        RAISE EXCEPTION 'Unauthorized: actor does not have treasury permissions.';
    END IF;
    IF p_record_id IS NULL OR p_transaction_date IS NULL THEN
        RAISE EXCEPTION 'Transaction ID and transaction date are required.';
    END IF;
    IF p_transaction_type IS NULL OR p_transaction_type NOT IN ('tithe', 'faith_promise', 'love_gift', 'pledge') THEN
        RAISE EXCEPTION 'Invalid transaction type: %', COALESCE(p_transaction_type, 'NULL');
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Transaction amount must be greater than 0.';
    END IF;
    IF p_transaction_type = 'pledge' AND NULLIF(BTRIM(COALESCE(p_pledge_purpose, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Pledge purpose is required for pledge transactions.';
    END IF;

    SELECT COALESCE(array_agg(fr.id), '{}'::UUID[])
    INTO v_actual_match_ids
    FROM public.financial_records fr
    WHERE p_member_id IS NOT NULL
      AND fr.member_id = p_member_id
      AND fr.transaction_date = p_transaction_date
      AND fr.id <> p_record_id
      AND fr.deleted_at IS NULL;
    IF COALESCE(array_length(v_actual_match_ids, 1), 0) > 0 AND NOT p_duplicate_override THEN
        RAISE EXCEPTION 'This member already has a contribution for this date. Confirm the duplicate warning to continue.';
    END IF;

    PERFORM set_config('app.current_actor_id', p_actor_id::TEXT, true);
    UPDATE public.financial_records
    SET member_id = p_member_id,
        transaction_date = p_transaction_date,
        transaction_type = p_transaction_type,
        amount = p_amount,
        pledge_purpose = CASE WHEN p_transaction_type = 'pledge' THEN BTRIM(p_pledge_purpose) ELSE NULL END,
        faith_promise_year = CASE
            WHEN p_transaction_type = 'faith_promise'
                THEN COALESCE(faith_promise_year, EXTRACT(YEAR FROM p_transaction_date)::INTEGER)
            ELSE NULL
        END,
        updated_at = NOW()
    WHERE id = p_record_id AND deleted_at IS NULL
    RETURNING * INTO v_updated;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active financial transaction % was not found.', p_record_id;
    END IF;
    IF COALESCE(array_length(v_actual_match_ids, 1), 0) > 0 AND p_duplicate_override THEN
        INSERT INTO public.financial_duplicate_override_log (
            financial_record_id, matching_record_ids, recorded_by
        ) VALUES (v_updated.id, v_actual_match_ids, p_actor_id);
    END IF;
    RETURN jsonb_build_object('success', true, 'record', to_jsonb(v_updated));
END;
$$;

REVOKE ALL ON FUNCTION public.create_financial_records_with_duplicate_audit(JSONB, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_financial_records_with_duplicate_audit(JSONB, UUID, BOOLEAN) TO service_role;
REVOKE ALL ON FUNCTION public.update_financial_record_by_id(UUID, UUID, DATE, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_financial_record_by_id(UUID, UUID, DATE, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, UUID, BOOLEAN) TO service_role;
