-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ReconciliationIssueKind" ADD VALUE 'CARD_DECLINES';
ALTER TYPE "ReconciliationIssueKind" ADD VALUE 'NEW_ACCOUNT_SUBSCRIPTIONS';
ALTER TYPE "ReconciliationIssueKind" ADD VALUE 'CHARGEBACK_RATE';

