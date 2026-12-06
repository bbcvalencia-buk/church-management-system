-- Update one financial transaction in place by its immutable database ID.
-- Existing financial rows and the legacy grouped-update RPC are left untouched.
-- The additive Treasury metadata columns are also ensured here so this migration can be applied independently.
ALTER TABLE public.financial_records
    ADD COLUMN IF NOT EXISTS payment_method TEXT,
    ADD COLUMN IF NOT EXISTS reference_number TEXT,
    ADD COLUMN IF NOT EXISTS envelope_number TEXT;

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
    p_actor_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_has_role BOOLEAN;
    v_updated public.financial_records%ROWTYPE;
BEGIN
    SELECT EXISTS (
        SELECT 1
        FROM public.user_roles
        WHERE user_id = p_actor_id
          AND role IN ('church_administrator', 'treasurer')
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

    PERFORM set_config('app.current_actor_id', p_actor_id::TEXT, true);

    UPDATE public.financial_records
    SET member_id = p_member_id,
        transaction_date = p_transaction_date,
        transaction_type = p_transaction_type,
        amount = p_amount,
        pledge_purpose = CASE
            WHEN p_transaction_type = 'pledge' THEN BTRIM(p_pledge_purpose)
            ELSE NULL
        END,
        payment_method = NULLIF(BTRIM(p_payment_method), ''),
        reference_number = NULLIF(BTRIM(p_reference_number), ''),
        envelope_number = NULLIF(BTRIM(p_envelope_number), ''),
        faith_promise_year = CASE
            WHEN p_transaction_type = 'faith_promise'
                THEN COALESCE(faith_promise_year, EXTRACT(YEAR FROM p_transaction_date)::INTEGER)
            ELSE NULL
        END,
        updated_at = NOW()
    WHERE id = p_record_id
      AND deleted_at IS NULL
    RETURNING * INTO v_updated;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Active financial transaction % was not found.', p_record_id;
    END IF;

    RETURN jsonb_build_object('success', true, 'record', to_jsonb(v_updated));
END;
$$;

REVOKE ALL ON FUNCTION public.update_financial_record_by_id(UUID, UUID, DATE, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_financial_record_by_id(UUID, UUID, DATE, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, UUID) FROM anon;
REVOKE ALL ON FUNCTION public.update_financial_record_by_id(UUID, UUID, DATE, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, UUID) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.update_financial_record_by_id(UUID, UUID, DATE, TEXT, NUMERIC, TEXT, TEXT, TEXT, TEXT, UUID) TO service_role;
