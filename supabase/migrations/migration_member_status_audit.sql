-- ============================================================================
-- Migration: Member Active/Inactive Status & Status Audit Log
-- Filename: migration_member_status_audit.sql
-- Safe to rerun. Never deletes or alters financial_records.
-- ============================================================================

-- 1. Add status columns to public.members if not already present
ALTER TABLE public.members
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'inactive')),
    ADD COLUMN IF NOT EXISTS status_changed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS status_changed_by UUID REFERENCES auth.users(id),
    ADD COLUMN IF NOT EXISTS inactivation_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_members_status ON public.members(status);

-- 2. Append-only Member Status Audit Log
CREATE TABLE IF NOT EXISTS public.member_status_audit_log (
    id BIGSERIAL PRIMARY KEY,
    member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
    previous_status TEXT NOT NULL,
    new_status TEXT NOT NULL,
    changed_by UUID REFERENCES auth.users(id),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reason TEXT
);

ALTER TABLE public.member_status_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "member_status_audit_select" ON public.member_status_audit_log;
CREATE POLICY "member_status_audit_select" ON public.member_status_audit_log
    FOR SELECT TO authenticated
    USING (public.app_is_church_admin() OR public.app_is_treasurer());

-- 3. Trigger to automatically record member status changes
CREATE OR REPLACE FUNCTION public.log_member_status_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    IF OLD.status IS DISTINCT FROM NEW.status THEN
        INSERT INTO public.member_status_audit_log (
            member_id,
            previous_status,
            new_status,
            changed_by,
            changed_at,
            reason
        ) VALUES (
            NEW.id,
            OLD.status,
            NEW.status,
            COALESCE(NEW.status_changed_by, auth.uid()),
            COALESCE(NEW.status_changed_at, NOW()),
            NEW.inactivation_reason
        );
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS log_member_status_change_trigger ON public.members;
CREATE TRIGGER log_member_status_change_trigger
    AFTER UPDATE OF status
    ON public.members
    FOR EACH ROW
    EXECUTE FUNCTION public.log_member_status_change();
