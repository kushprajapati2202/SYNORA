-- Application role: no BYPASSRLS, not the table owner, so row-level security applies.
-- Local development credentials only. Use a secret manager in staging/production.
CREATE ROLE devmemory_app LOGIN PASSWORD 'devmemory_app' NOSUPERUSER NOBYPASSRLS;
CREATE DATABASE devmemory_test OWNER devmemory;
