-- Row-level security and privilege model (PRD §9.2).
--
-- * The owner role (devmemory) bypasses RLS and is used only for migrations,
--   identity resolution, webhook routing and job claiming.
-- * The application role (devmemory_app) is subject to RLS. Every request sets
--   app.organization_id transaction-locally from verified identity (withTenant).
-- * If the tenant context is missing, app_current_org() is NULL and every
--   policy evaluates to false: deny by default.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'devmemory_app') THEN
    CREATE ROLE devmemory_app LOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_current_org() RETURNS uuid
  LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.organization_id', true), '')::uuid $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO devmemory_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_current_org() TO devmemory_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON
  organizations, organization_members, invitations, clients, projects, project_members,
  repositories, agent_installations, agent_project_scopes, agent_sessions,
  knowledge_items, knowledge_sources, knowledge_relations, knowledge_versions,
  change_events, change_impacts, irys_workspaces, irys_sync_records,
  outbox_events, notifications
TO devmemory_app;
--> statement-breakpoint
-- Audit log: the application may only append and read.
GRANT SELECT, INSERT ON audit_logs TO devmemory_app;
--> statement-breakpoint
-- Users: the application may read public profile columns only (never password hashes).
GRANT SELECT (id, email, display_name, status, created_at) ON users TO devmemory_app;
--> statement-breakpoint
-- user_sessions and webhook_deliveries are intentionally not granted to devmemory_app.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'organization_members', 'invitations', 'clients', 'projects', 'project_members',
    'repositories', 'agent_installations', 'agent_project_scopes', 'agent_sessions',
    'knowledge_items', 'knowledge_sources', 'knowledge_relations', 'knowledge_versions',
    'change_events', 'change_impacts', 'irys_workspaces', 'irys_sync_records',
    'outbox_events', 'audit_logs', 'notifications'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I TO devmemory_app USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org())',
      t);
  END LOOP;
END $$;
--> statement-breakpoint
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON organizations TO devmemory_app
  USING (id = app_current_org()) WITH CHECK (id = app_current_org());
--> statement-breakpoint
-- Append-only audit log, enforced for every role including the owner.
CREATE OR REPLACE FUNCTION audit_logs_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END $$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only();
