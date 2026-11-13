-- AlterTable
ALTER TABLE "roster_imports" ADD COLUMN     "families_created" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "group_by_phone" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "header_row_index" INTEGER,
ADD COLUMN     "header_signature" TEXT,
ADD COLUMN     "mapping_used" JSONB;
