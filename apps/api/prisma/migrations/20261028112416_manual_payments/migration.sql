-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "recorded_by_id" UUID,
ALTER COLUMN "import_id" DROP NOT NULL;
