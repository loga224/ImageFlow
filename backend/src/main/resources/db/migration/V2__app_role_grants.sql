-- Runtime role imageflow_app: DML on business tables, INSERT/SELECT only on append-only tables.
-- The role is created by scripts/start-postgres.ps1; in test databases it may not exist (then this is a no-op).
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'imageflow_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO imageflow_app;
        GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO imageflow_app;
        REVOKE UPDATE, DELETE, TRUNCATE ON audit_event, reconciliation_action, workflow_event FROM imageflow_app;
        REVOKE DELETE, TRUNCATE ON report FROM imageflow_app;
        REVOKE ALL ON flyway_schema_history FROM imageflow_app;
        GRANT SELECT ON flyway_schema_history TO imageflow_app;
    END IF;
END $$;
