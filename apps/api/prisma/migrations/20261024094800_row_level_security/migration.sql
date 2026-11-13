-- Row-level security: the backstop behind the school-scoped Prisma client (PLAN.md §9).
-- The app's school-scoped client connects as `feewise_app` (created by prisma/roles.sql) and sets `app.school_id` in
-- every transaction. Policies let it see and write only that school's rows; with no school set it sees nothing.
-- The owner role (`feewise`) runs migrations, the seed, the guard, auth, audit and the purge job; row-level security
-- doesn't apply to it because the tables aren't FORCEd.
-- `users`, `audit_logs` and `_prisma_migrations` get no grants at all: the school-scoped client can't read them.

GRANT USAGE ON SCHEMA public TO feewise_app;

-- schools: a school may read and update its own row only.
ALTER TABLE "schools" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, UPDATE ON "schools" TO feewise_app;
CREATE POLICY school_isolation ON "schools" TO feewise_app
  USING ("id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "allocations" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "allocations" TO feewise_app;
CREATE POLICY school_isolation ON "allocations" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "bank_accounts" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "bank_accounts" TO feewise_app;
CREATE POLICY school_isolation ON "bank_accounts" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "class_fees" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "class_fees" TO feewise_app;
CREATE POLICY school_isolation ON "class_fees" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "classes" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "classes" TO feewise_app;
CREATE POLICY school_isolation ON "classes" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "column_mappings" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "column_mappings" TO feewise_app;
CREATE POLICY school_isolation ON "column_mappings" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "discounts" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "discounts" TO feewise_app;
CREATE POLICY school_isolation ON "discounts" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "enrolment_fee_items" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "enrolment_fee_items" TO feewise_app;
CREATE POLICY school_isolation ON "enrolment_fee_items" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "enrolments" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "enrolments" TO feewise_app;
CREATE POLICY school_isolation ON "enrolments" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "families" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "families" TO feewise_app;
CREATE POLICY school_isolation ON "families" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "fee_item_classes" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "fee_item_classes" TO feewise_app;
CREATE POLICY school_isolation ON "fee_item_classes" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "fee_items" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "fee_items" TO feewise_app;
CREATE POLICY school_isolation ON "fee_items" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "guardians" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "guardians" TO feewise_app;
CREATE POLICY school_isolation ON "guardians" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "invites" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "invites" TO feewise_app;
CREATE POLICY school_isolation ON "invites" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "match_runs" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "match_runs" TO feewise_app;
CREATE POLICY school_isolation ON "match_runs" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "operator_assignments" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "operator_assignments" TO feewise_app;
CREATE POLICY school_isolation ON "operator_assignments" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "payer_aliases" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "payer_aliases" TO feewise_app;
CREATE POLICY school_isolation ON "payer_aliases" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "reports" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "reports" TO feewise_app;
CREATE POLICY school_isolation ON "reports" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "roster_imports" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "roster_imports" TO feewise_app;
CREATE POLICY school_isolation ON "roster_imports" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "school_memberships" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "school_memberships" TO feewise_app;
CREATE POLICY school_isolation ON "school_memberships" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "statement_imports" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "statement_imports" TO feewise_app;
CREATE POLICY school_isolation ON "statement_imports" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "stored_files" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "stored_files" TO feewise_app;
CREATE POLICY school_isolation ON "stored_files" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "students" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "students" TO feewise_app;
CREATE POLICY school_isolation ON "students" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "terms" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "terms" TO feewise_app;
CREATE POLICY school_isolation ON "terms" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "transaction_outcomes" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "transaction_outcomes" TO feewise_app;
CREATE POLICY school_isolation ON "transaction_outcomes" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);

ALTER TABLE "transactions" ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON "transactions" TO feewise_app;
CREATE POLICY school_isolation ON "transactions" TO feewise_app
  USING ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid)
  WITH CHECK ("school_id" = NULLIF(current_setting('app.school_id', true), '')::uuid);
