-- AlterTable
ALTER TABLE "payer_aliases" ALTER COLUMN "created_by_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "reports" ALTER COLUMN "generated_by_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "roster_imports" ALTER COLUMN "created_by_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "statement_imports" ADD COLUMN     "bank_name" TEXT,
ADD COLUMN     "header_row_index" INTEGER,
ADD COLUMN     "header_signature" TEXT,
ADD COLUMN     "mapping_used" JSONB,
ALTER COLUMN "created_by_id" DROP NOT NULL;
