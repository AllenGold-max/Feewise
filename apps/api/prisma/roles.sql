-- One-time setup, run as a Postgres superuser before `prisma migrate` (PLAN.md §9, row-level security).
-- Creates the restricted role the app's school-scoped client connects as. Migrations and the platform client keep
-- using the owner role (`feewise`), which row-level security doesn't apply to.
--
--   psql -U postgres -d feewise -v app_password=<password> -f apps/api/prisma/roles.sql
--
-- Development uses the password `feewise_app` (see .env.example). Never reuse it anywhere real.

\if :{?app_password}
\else
  \set app_password feewise_app
\endif

SELECT format('CREATE ROLE feewise_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'feewise_app') \gexec

-- The migration grants table access; the role also needs to reach the databases.
GRANT CONNECT ON DATABASE feewise TO feewise_app;
SELECT 'GRANT CONNECT ON DATABASE feewise_test TO feewise_app' WHERE EXISTS (SELECT 1 FROM pg_database WHERE datname = 'feewise_test') \gexec
