-- CreateEnum
CREATE TYPE "ModerationAction" AS ENUM ('DISMISS', 'REMOVE_POST', 'WARN');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'MODERATION_POST_REMOVED';
ALTER TYPE "NotificationType" ADD VALUE 'MODERATION_WARNING';
ALTER TYPE "NotificationType" ADD VALUE 'REPORT_DECIDED';

-- AlterTable
ALTER TABLE "Report" ADD COLUMN     "resolution" "ModerationAction",
ADD COLUMN     "resolutionNote" TEXT,
ADD COLUMN     "resolvedByUserId" UUID;

-- CreateTable
CREATE TABLE "CreatorWarning" (
    "id" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "reportId" UUID,
    "reason" TEXT NOT NULL,
    "createdByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreatorWarning_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CreatorWarning_creatorId_createdAt_idx" ON "CreatorWarning"("creatorId", "createdAt");

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreatorWarning" ADD CONSTRAINT "CreatorWarning_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreatorWarning" ADD CONSTRAINT "CreatorWarning_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "Report"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreatorWarning" ADD CONSTRAINT "CreatorWarning_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Decisão completa ou nenhuma: ação, responsável e data andam juntos.
ALTER TABLE "Report" ADD CONSTRAINT "Report_resolution_complete" CHECK (
  ("resolution" IS NULL) = ("resolvedByUserId" IS NULL)
  AND ("resolution" IS NULL OR "resolvedAt" IS NOT NULL)
);

ALTER TABLE "CreatorWarning" ADD CONSTRAINT "CreatorWarning_reason_present"
  CHECK (length(trim("reason")) >= 10);

-- Advertência é histórico: só inserção.
CREATE OR REPLACE FUNCTION pc_creator_warning_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Advertências não são alteradas nem apagadas.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "CreatorWarning_immutable"
  BEFORE UPDATE OR DELETE ON "CreatorWarning"
  FOR EACH ROW EXECUTE FUNCTION pc_creator_warning_immutable();
