-- Anonymous contributions have no contributor member_id. Keep the actor in
-- performed_by while allowing the audit log's contributor reference to be NULL.
ALTER TABLE public.financial_audit_log
    ALTER COLUMN member_id DROP NOT NULL;
