-- 005-audit-role.sql — privilege model for the immutable audit trail
-- (FR6.1/FR6.2, BR1.4, NFR2.4 of security-design.md).
--
-- Two roles:
--   audit_owner — owns the audit_log schema objects (table, index,
--                 constraints). Never used by application code.
--   app_role    — the application's database role. Holds INSERT + SELECT on
--                 audit_log ONLY: no UPDATE, no DELETE — audit rows are
--                 immutable at the database level (BR1.4).
--
-- Run this script once after migration 005_create_audit_log has created the
-- table, as a superuser or the table's current owner (e.g. via the compose
-- DB init mechanism or an operator session). `app_role` is the conventional
-- name for the application role: if DATABASE_URL connects as a different
-- role, grant to that role instead of (or in addition to) app_role.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'audit_owner') THEN
    CREATE ROLE audit_owner NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_role') THEN
    CREATE ROLE app_role NOLOGIN;
  END IF;
END
$$;

-- The audit-scoped owner role owns the table and its index (the index is
-- listed explicitly so re-running after a rebuild keeps ownership aligned).
ALTER TABLE audit_log OWNER TO audit_owner;
ALTER INDEX idx_audit_log_timestamp OWNER TO audit_owner;

-- Application privileges: append and read only. UPDATE and DELETE are never
-- granted — a compromised application process cannot rewrite or erase
-- history (BR1.4, security-design.md "Data Protection").
GRANT INSERT, SELECT ON audit_log TO app_role;
REVOKE UPDATE, DELETE ON audit_log FROM PUBLIC;
REVOKE UPDATE, DELETE ON audit_log FROM app_role;
