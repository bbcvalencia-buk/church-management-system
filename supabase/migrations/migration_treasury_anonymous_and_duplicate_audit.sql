-- Additive Treasury fields. Existing contribution rows and references are preserved.
ALTER TABLE public.financial_records
    ALTER COLUMN member_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS payment_method TEXT,
    ADD COLUMN IF NOT EXISTS reference_number TEXT,
    ADD COLUMN IF NOT EXISTS envelope_number TEXT;

CREATE TABLE IF NOT EXISTS public.financial_duplicate_override_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    financial_record_id UUID NOT NULL REFERENCES public.financial_records(id) ON DELETE RESTRICT,
    matching_record_ids UUID[] NOT NULL DEFAULT '{}',
    recorded_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_financial_duplicate_override_record
    ON public.financial_duplicate_override_log(financial_record_id);

ALTER TABLE public.financial_duplicate_override_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.financial_duplicate_override_log FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.financial_duplicate_override_log TO service_role;

COMMENT ON COLUMN public.financial_records.member_id IS
    'Null identifies an anonymous contribution; existing member-linked records remain unchanged.';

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
        WHERE fr.member_id IS NOT DISTINCT FROM v_member_id
          AND fr.transaction_date = (v_record->>'transaction_date')::DATE
          AND fr.transaction_type = v_record->>'transaction_type'
          AND fr.amount = (v_record->>'amount')::NUMERIC
          AND COALESCE(fr.pledge_purpose, '') = COALESCE(NULLIF(BTRIM(v_record->>'pledge_purpose'), ''), '')
          AND fr.deleted_at IS NULL;
        IF COALESCE(array_length(v_actual_match_ids, 1), 0) > 0 AND NOT p_duplicate_override THEN
            RAISE EXCEPTION 'A matching contribution already exists. Confirm the duplicate warning to continue.';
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

REVOKE ALL ON FUNCTION public.create_financial_records_with_duplicate_audit(JSONB, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_financial_records_with_duplicate_audit(JSONB, UUID, BOOLEAN) TO service_role;
