-- CreateEnum
CREATE TYPE "platform_role" AS ENUM ('OPERATOR');

-- CreateEnum
CREATE TYPE "school_role" AS ENUM ('PROPRIETOR', 'BURSAR');

-- CreateEnum
CREATE TYPE "term_name" AS ENUM ('FIRST', 'SECOND', 'THIRD');

-- CreateEnum
CREATE TYPE "term_status" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "student_status" AS ENUM ('ACTIVE', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "discount_kind" AS ENUM ('PERCENT', 'FIXED');

-- CreateEnum
CREATE TYPE "discount_reason" AS ENUM ('SCHOLARSHIP', 'SIBLING', 'STAFF', 'OTHER');

-- CreateEnum
CREATE TYPE "file_purpose" AS ENUM ('STATEMENT', 'ROSTER', 'REPORT_PDF', 'DEBTOR_XLSX');

-- CreateEnum
CREATE TYPE "mapping_kind" AS ENUM ('STATEMENT', 'ROSTER');

-- CreateEnum
CREATE TYPE "import_status" AS ENUM ('UPLOADED', 'NEEDS_MAPPING', 'QUEUED', 'PROCESSING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "transaction_channel" AS ENUM ('TRANSFER', 'CASH', 'POS', 'OTHER');

-- CreateEnum
CREATE TYPE "match_run_status" AS ENUM ('RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "outcome_status" AS ENUM ('AUTO_MATCHED', 'CONFIRMED', 'NEEDS_CONFIRMATION', 'NOT_A_FEE', 'DUPLICATE');

-- CreateEnum
CREATE TYPE "match_method" AS ENUM ('DIRECT', 'INSTALMENT', 'SIBLING');

-- CreateEnum
CREATE TYPE "alias_kind" AS ENUM ('SENDER', 'NARRATION_PHRASE');

-- CreateEnum
CREATE TYPE "report_status" AS ENUM ('QUEUED', 'GENERATING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "schools" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "schools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT,
    "name" TEXT NOT NULL,
    "platform_role" "platform_role",
    "disabled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "school_memberships" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "school_role" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "school_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operator_assignments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operator_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "terms" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "session" TEXT NOT NULL,
    "name" "term_name" NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "status" "term_status" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "terms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "classes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "families" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "display_name" TEXT NOT NULL,
    "code" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "families_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guardians" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "relationship" TEXT,
    "phone_encrypted" TEXT,
    "phone_hash" TEXT,
    "email" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "guardians_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "students" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "family_id" UUID NOT NULL,
    "first_name" TEXT NOT NULL,
    "middle_name" TEXT,
    "last_name" TEXT NOT NULL,
    "known_as" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "external_id" TEXT,
    "status" "student_status" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrolments" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "term_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "opening_balance_kobo" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "enrolments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_fees" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "term_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "amount_kobo" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "class_fees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_items" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "term_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "amount_kobo" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fee_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fee_item_classes" (
    "school_id" UUID NOT NULL,
    "fee_item_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,

    CONSTRAINT "fee_item_classes_pkey" PRIMARY KEY ("fee_item_id","class_id")
);

-- CreateTable
CREATE TABLE "enrolment_fee_items" (
    "school_id" UUID NOT NULL,
    "enrolment_id" UUID NOT NULL,
    "fee_item_id" UUID NOT NULL,

    CONSTRAINT "enrolment_fee_items_pkey" PRIMARY KEY ("enrolment_id","fee_item_id")
);

-- CreateTable
CREATE TABLE "discounts" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "enrolment_id" UUID NOT NULL,
    "kind" "discount_kind" NOT NULL,
    "percent_bps" INTEGER,
    "amount_kobo" BIGINT,
    "reason" "discount_reason" NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "discounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bank_accounts" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "bank_name" TEXT NOT NULL,
    "account_name_masked" TEXT,
    "account_last4" VARCHAR(4) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bank_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stored_files" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "purpose" "file_purpose" NOT NULL,
    "storage_key" TEXT NOT NULL,
    "wrapped_data_key" TEXT NOT NULL,
    "iv" TEXT NOT NULL,
    "auth_tag" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "delete_after" DATE,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "column_mappings" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "kind" "mapping_kind" NOT NULL,
    "bank_name" TEXT,
    "header_signature" TEXT NOT NULL,
    "mapping" JSONB NOT NULL,
    "date_format" TEXT,
    "header_row_index" INTEGER NOT NULL,
    "last_used_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "column_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statement_imports" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "term_id" UUID NOT NULL,
    "bank_account_id" UUID,
    "file_id" UUID,
    "mapping_id" UUID,
    "status" "import_status" NOT NULL DEFAULT 'UPLOADED',
    "period_start" DATE,
    "period_end" DATE,
    "credits_count" INTEGER NOT NULL DEFAULT 0,
    "debits_skipped" INTEGER NOT NULL DEFAULT 0,
    "duplicates_skipped" INTEGER NOT NULL DEFAULT 0,
    "skipped_rows" JSONB NOT NULL DEFAULT '[]',
    "error_code" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "statement_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roster_imports" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "term_id" UUID NOT NULL,
    "file_id" UUID,
    "mapping_id" UUID,
    "status" "import_status" NOT NULL DEFAULT 'UPLOADED',
    "students_created" INTEGER NOT NULL DEFAULT 0,
    "students_updated" INTEGER NOT NULL DEFAULT 0,
    "skipped_rows" JSONB NOT NULL DEFAULT '[]',
    "error_code" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "roster_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "term_id" UUID NOT NULL,
    "import_id" UUID NOT NULL,
    "posted_at" TIMESTAMPTZ(3),
    "value_date" DATE NOT NULL,
    "amount_kobo" BIGINT NOT NULL,
    "narration" TEXT NOT NULL,
    "sender_name" TEXT,
    "reference" TEXT,
    "channel" "transaction_channel" NOT NULL DEFAULT 'OTHER',
    "fingerprint" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_runs" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "term_id" UUID NOT NULL,
    "engine_version" TEXT NOT NULL,
    "status" "match_run_status" NOT NULL DEFAULT 'RUNNING',
    "from_scratch" BOOLEAN NOT NULL DEFAULT false,
    "triggered_by_id" UUID,
    "stats" JSONB NOT NULL DEFAULT '{}',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "match_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction_outcomes" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "match_run_id" UUID,
    "status" "outcome_status" NOT NULL,
    "method" "match_method",
    "via_rule" BOOLEAN NOT NULL DEFAULT false,
    "confidence" INTEGER NOT NULL,
    "reasons" JSONB NOT NULL DEFAULT '[]',
    "flags" JSONB NOT NULL DEFAULT '[]',
    "suggestion" JSONB,
    "engine_version" TEXT NOT NULL,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "transaction_outcomes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "allocations" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "transaction_id" UUID NOT NULL,
    "enrolment_id" UUID NOT NULL,
    "amount_kobo" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payer_aliases" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "kind" "alias_kind" NOT NULL,
    "normalised_text" TEXT NOT NULL,
    "family_id" UUID NOT NULL,
    "student_id" UUID,
    "source_transaction_id" UUID,
    "created_by_id" UUID NOT NULL,
    "disabled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payer_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reports" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "term_id" UUID NOT NULL,
    "status" "report_status" NOT NULL DEFAULT 'QUEUED',
    "as_of" DATE NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "next_report_on" DATE NOT NULL,
    "snapshot" JSONB,
    "pdf_file_id" UUID,
    "xlsx_file_id" UUID,
    "generated_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "school_id" UUID,
    "actor_user_id" UUID,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT,
    "request_id" TEXT,
    "meta" JSONB NOT NULL DEFAULT '{}',
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "schools_slug_key" ON "schools"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "school_memberships_user_id_idx" ON "school_memberships"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "school_memberships_school_id_user_id_key" ON "school_memberships"("school_id", "user_id");

-- CreateIndex
CREATE INDEX "operator_assignments_user_id_idx" ON "operator_assignments"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "operator_assignments_school_id_user_id_key" ON "operator_assignments"("school_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "terms_school_id_session_name_key" ON "terms"("school_id", "session", "name");

-- CreateIndex
CREATE INDEX "classes_school_id_sort_order_idx" ON "classes"("school_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "classes_school_id_code_key" ON "classes"("school_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "families_school_id_code_key" ON "families"("school_id", "code");

-- CreateIndex
CREATE INDEX "guardians_school_id_family_id_idx" ON "guardians"("school_id", "family_id");

-- CreateIndex
CREATE INDEX "guardians_school_id_phone_hash_idx" ON "guardians"("school_id", "phone_hash");

-- CreateIndex
CREATE INDEX "students_school_id_family_id_idx" ON "students"("school_id", "family_id");

-- CreateIndex
CREATE INDEX "students_school_id_last_name_idx" ON "students"("school_id", "last_name");

-- CreateIndex
CREATE UNIQUE INDEX "students_school_id_external_id_key" ON "students"("school_id", "external_id");

-- CreateIndex
CREATE INDEX "enrolments_school_id_term_id_class_id_idx" ON "enrolments"("school_id", "term_id", "class_id");

-- CreateIndex
CREATE UNIQUE INDEX "enrolments_student_id_term_id_key" ON "enrolments"("student_id", "term_id");

-- CreateIndex
CREATE INDEX "class_fees_school_id_term_id_idx" ON "class_fees"("school_id", "term_id");

-- CreateIndex
CREATE UNIQUE INDEX "class_fees_term_id_class_id_key" ON "class_fees"("term_id", "class_id");

-- CreateIndex
CREATE INDEX "fee_items_school_id_term_id_idx" ON "fee_items"("school_id", "term_id");

-- CreateIndex
CREATE UNIQUE INDEX "fee_items_term_id_name_key" ON "fee_items"("term_id", "name");

-- CreateIndex
CREATE INDEX "fee_item_classes_school_id_idx" ON "fee_item_classes"("school_id");

-- CreateIndex
CREATE INDEX "enrolment_fee_items_school_id_fee_item_id_idx" ON "enrolment_fee_items"("school_id", "fee_item_id");

-- CreateIndex
CREATE INDEX "discounts_school_id_enrolment_id_idx" ON "discounts"("school_id", "enrolment_id");

-- CreateIndex
CREATE UNIQUE INDEX "bank_accounts_school_id_bank_name_account_last4_key" ON "bank_accounts"("school_id", "bank_name", "account_last4");

-- CreateIndex
CREATE UNIQUE INDEX "stored_files_storage_key_key" ON "stored_files"("storage_key");

-- CreateIndex
CREATE INDEX "stored_files_school_id_sha256_idx" ON "stored_files"("school_id", "sha256");

-- CreateIndex
CREATE INDEX "stored_files_delete_after_idx" ON "stored_files"("delete_after");

-- CreateIndex
CREATE UNIQUE INDEX "column_mappings_school_id_kind_header_signature_key" ON "column_mappings"("school_id", "kind", "header_signature");

-- CreateIndex
CREATE UNIQUE INDEX "statement_imports_file_id_key" ON "statement_imports"("file_id");

-- CreateIndex
CREATE INDEX "statement_imports_school_id_term_id_idx" ON "statement_imports"("school_id", "term_id");

-- CreateIndex
CREATE UNIQUE INDEX "roster_imports_file_id_key" ON "roster_imports"("file_id");

-- CreateIndex
CREATE INDEX "roster_imports_school_id_term_id_idx" ON "roster_imports"("school_id", "term_id");

-- CreateIndex
CREATE INDEX "transactions_school_id_term_id_value_date_idx" ON "transactions"("school_id", "term_id", "value_date");

-- CreateIndex
CREATE INDEX "transactions_import_id_idx" ON "transactions"("import_id");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_school_id_fingerprint_key" ON "transactions"("school_id", "fingerprint");

-- CreateIndex
CREATE INDEX "match_runs_school_id_term_id_started_at_idx" ON "match_runs"("school_id", "term_id", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_outcomes_transaction_id_key" ON "transaction_outcomes"("transaction_id");

-- CreateIndex
CREATE INDEX "transaction_outcomes_school_id_status_idx" ON "transaction_outcomes"("school_id", "status");

-- CreateIndex
CREATE INDEX "allocations_school_id_enrolment_id_idx" ON "allocations"("school_id", "enrolment_id");

-- CreateIndex
CREATE UNIQUE INDEX "allocations_transaction_id_enrolment_id_key" ON "allocations"("transaction_id", "enrolment_id");

-- CreateIndex
CREATE INDEX "payer_aliases_school_id_family_id_idx" ON "payer_aliases"("school_id", "family_id");

-- CreateIndex
CREATE UNIQUE INDEX "payer_aliases_school_id_kind_normalised_text_key" ON "payer_aliases"("school_id", "kind", "normalised_text");

-- CreateIndex
CREATE UNIQUE INDEX "reports_pdf_file_id_key" ON "reports"("pdf_file_id");

-- CreateIndex
CREATE UNIQUE INDEX "reports_xlsx_file_id_key" ON "reports"("xlsx_file_id");

-- CreateIndex
CREATE INDEX "reports_school_id_term_id_created_at_idx" ON "reports"("school_id", "term_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_school_id_at_idx" ON "audit_logs"("school_id", "at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_user_id_at_idx" ON "audit_logs"("actor_user_id", "at");

-- AddForeignKey
ALTER TABLE "school_memberships" ADD CONSTRAINT "school_memberships_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_memberships" ADD CONSTRAINT "school_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_assignments" ADD CONSTRAINT "operator_assignments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "operator_assignments" ADD CONSTRAINT "operator_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "terms" ADD CONSTRAINT "terms_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "classes" ADD CONSTRAINT "classes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "families" ADD CONSTRAINT "families_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardians" ADD CONSTRAINT "guardians_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guardians" ADD CONSTRAINT "guardians_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "families"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_fees" ADD CONSTRAINT "class_fees_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_fees" ADD CONSTRAINT "class_fees_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_fees" ADD CONSTRAINT "class_fees_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_items" ADD CONSTRAINT "fee_items_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_items" ADD CONSTRAINT "fee_items_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_item_classes" ADD CONSTRAINT "fee_item_classes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_item_classes" ADD CONSTRAINT "fee_item_classes_fee_item_id_fkey" FOREIGN KEY ("fee_item_id") REFERENCES "fee_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fee_item_classes" ADD CONSTRAINT "fee_item_classes_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolment_fee_items" ADD CONSTRAINT "enrolment_fee_items_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolment_fee_items" ADD CONSTRAINT "enrolment_fee_items_enrolment_id_fkey" FOREIGN KEY ("enrolment_id") REFERENCES "enrolments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolment_fee_items" ADD CONSTRAINT "enrolment_fee_items_fee_item_id_fkey" FOREIGN KEY ("fee_item_id") REFERENCES "fee_items"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discounts" ADD CONSTRAINT "discounts_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discounts" ADD CONSTRAINT "discounts_enrolment_id_fkey" FOREIGN KEY ("enrolment_id") REFERENCES "enrolments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "column_mappings" ADD CONSTRAINT "column_mappings_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statement_imports" ADD CONSTRAINT "statement_imports_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statement_imports" ADD CONSTRAINT "statement_imports_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statement_imports" ADD CONSTRAINT "statement_imports_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "bank_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statement_imports" ADD CONSTRAINT "statement_imports_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "statement_imports" ADD CONSTRAINT "statement_imports_mapping_id_fkey" FOREIGN KEY ("mapping_id") REFERENCES "column_mappings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roster_imports" ADD CONSTRAINT "roster_imports_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roster_imports" ADD CONSTRAINT "roster_imports_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roster_imports" ADD CONSTRAINT "roster_imports_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "roster_imports" ADD CONSTRAINT "roster_imports_mapping_id_fkey" FOREIGN KEY ("mapping_id") REFERENCES "column_mappings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "statement_imports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_runs" ADD CONSTRAINT "match_runs_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_runs" ADD CONSTRAINT "match_runs_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_outcomes" ADD CONSTRAINT "transaction_outcomes_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_outcomes" ADD CONSTRAINT "transaction_outcomes_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_outcomes" ADD CONSTRAINT "transaction_outcomes_match_run_id_fkey" FOREIGN KEY ("match_run_id") REFERENCES "match_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_enrolment_id_fkey" FOREIGN KEY ("enrolment_id") REFERENCES "enrolments"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payer_aliases" ADD CONSTRAINT "payer_aliases_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payer_aliases" ADD CONSTRAINT "payer_aliases_family_id_fkey" FOREIGN KEY ("family_id") REFERENCES "families"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payer_aliases" ADD CONSTRAINT "payer_aliases_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payer_aliases" ADD CONSTRAINT "payer_aliases_source_transaction_id_fkey" FOREIGN KEY ("source_transaction_id") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "terms"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_pdf_file_id_fkey" FOREIGN KEY ("pdf_file_id") REFERENCES "stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_xlsx_file_id_fkey" FOREIGN KEY ("xlsx_file_id") REFERENCES "stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;
