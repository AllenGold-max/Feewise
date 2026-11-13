-- CreateEnum
CREATE TYPE "operator_access_status" AS ENUM ('PENDING', 'ACTIVE', 'DECLINED', 'REMOVED');

-- AlterTable
ALTER TABLE "operator_assignments" ADD COLUMN     "decided_at" TIMESTAMPTZ(3),
ADD COLUMN     "decided_by_id" UUID,
ADD COLUMN     "expires_at" TIMESTAMPTZ(3),
ADD COLUMN     "requested_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "status" "operator_access_status" NOT NULL DEFAULT 'PENDING';

-- Operators assigned before approvals existed keep working for 30 days; after that the proprietor decides.
UPDATE "operator_assignments" SET "status" = 'ACTIVE', "expires_at" = now() + interval '30 days';
