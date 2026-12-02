-- ============================================================================
-- Migration: Atomic Batch Create RPC for Bulk Sunday Collection Entry
-- Filename: migration_treasury_collection_sessions.sql
-- Safe to rerun. Does NOT drop or modify existing financial records.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.batch_create_financial_records(
    p_records JSONB,
    p_actor_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_has_role BOOLEAN;
    v_item JSONB;
    v_member_id UUID;
    v_date DATE;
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

    IF p_records IS NULL OR jsonb_typeof(p_records) <> 'array' OR jsonb_array_length(p_records) = 0 THEN
        RAISE EXCEPTION 'At least one financial record is required for batch submission.';
    END IF;

    -- Set actor context for audit triggers
    PERFORM set_config('app.current_actor_id', p_actor_id::TEXT, true);

    -- Validate all records before inserting any
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_records)
    LOOP
        v_member_id := (v_item->>'member_id')::UUID;
        v_date := (v_item->>'transaction_date')::DATE;
        v_type := v_item->>'transaction_type';
        v_amount := (v_item->>'amount')::NUMERIC;

        IF v_member_id IS NULL OR v_date IS NULL THEN
            RAISE EXCEPTION 'Each record must include a valid member_id and transaction_date.';
        END IF;

        IF v_type NOT IN ('tithe', 'faith_promise', 'love_gift', 'pledge') THEN
            RAISE EXCEPTION 'Invalid transaction type: %', COALESCE(v_type, 'NULL');
        END IF;

        IF v_amount IS NULL OR v_amount <= 0 THEN
            RAISE EXCEPTION 'Transaction amount must be greater than 0.';
        END IF;
    END LOOP;

    -- Insert all records atomically (enforce_period_lock_trigger checks each row's date)
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_records)
    LOOP
        v_member_id := (v_item->>'member_id')::UUID;
        v_date := (v_item->>'transaction_date')::DATE;
        v_type := v_item->>'transaction_type';
        v_amount := (v_item->>'amount')::NUMERIC;
        v_purpose := NULLIF(TRIM(COALESCE(v_item->>'pledge_purpose', '')), '');
        v_faith_promise_year := CASE
            WHEN v_type = 'faith_promise' THEN COALESCE(NULLIF(v_item->>'faith_promise_year', '')::INTEGER, EXTRACT(YEAR FROM v_date)::INTEGER)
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
            v_member_id,
            v_date,
            v_type,
            v_amount,
            CASE WHEN v_type = 'pledge' THEN COALESCE(v_purpose, 'Unspecified') ELSE NULL END,
            v_faith_promise_year
        );

        v_inserted_count := v_inserted_count + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'inserted_count', v_inserted_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public.batch_create_financial_records(JSONB, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.batch_create_financial_records(JSONB, UUID) FROM anon;
REVOKE ALL ON FUNCTION public.batch_create_financial_records(JSONB, UUID) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.batch_create_financial_records(JSONB, UUID) TO service_role;
