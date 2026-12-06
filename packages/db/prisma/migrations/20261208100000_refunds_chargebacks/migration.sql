-- CreateEnum
CREATE TYPE "RefundReason" AS ENUM ('FIRST_CHARGE_WINDOW', 'ADMIN_GRANTED', 'DUPLICATE_PAYMENT', 'PAYMENT_AFTER_END');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('REQUESTED', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "ReconciliationIssueKind" AS ENUM ('STATUS_MISMATCH', 'AMOUNT_MISMATCH', 'UNKNOWN_CHARGE', 'DUPLICATE_PAYMENT', 'PAYMENT_AFTER_END', 'REFUND_FAILED', 'LEDGER_UNBALANCED');

-- CreateEnum
CREATE TYPE "ReconciliationIssueStatus" AS ENUM ('OPEN', 'RESOLVED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LedgerTransactionKind" ADD VALUE 'REFUND';
ALTER TYPE "LedgerTransactionKind" ADD VALUE 'CHARGEBACK';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'SUBSCRIPTION_REFUNDED';
ALTER TYPE "NotificationType" ADD VALUE 'SUBSCRIPTION_CHARGEBACK';
ALTER TYPE "NotificationType" ADD VALUE 'PAYMENT_REFUNDED';
ALTER TYPE "NotificationType" ADD VALUE 'CREATOR_SUBSCRIPTION_REFUNDED';
ALTER TYPE "NotificationType" ADD VALUE 'CREATOR_CHARGEBACK';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PaymentStatus" ADD VALUE 'REFUNDED';
ALTER TYPE "PaymentStatus" ADD VALUE 'CHARGED_BACK';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "SandboxChargeStatus" ADD VALUE 'REFUNDED';
ALTER TYPE "SandboxChargeStatus" ADD VALUE 'CHARGEBACK';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "SubscriptionNoticeKind" ADD VALUE 'REFUNDED';
ALTER TYPE "SubscriptionNoticeKind" ADD VALUE 'CHARGEBACK';
ALTER TYPE "SubscriptionNoticeKind" ADD VALUE 'PAYMENT_REFUNDED';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "chargedBackAt" TIMESTAMPTZ(3),
ADD COLUMN     "refundedAt" TIMESTAMPTZ(3),
ADD COLUMN     "surplus" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Refund" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "reason" "RefundReason" NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "amountCents" INTEGER NOT NULL,
    "isTest" BOOLEAN NOT NULL,
    "requestedByUserId" UUID,
    "note" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "failureReason" TEXT,
    "ledgerTransactionId" UUID,
    "completedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Chargeback" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "isTest" BOOLEAN NOT NULL,
    "ledgerTransactionId" UUID NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Chargeback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconciliationIssue" (
    "id" UUID NOT NULL,
    "kind" "ReconciliationIssueKind" NOT NULL,
    "status" "ReconciliationIssueStatus" NOT NULL DEFAULT 'OPEN',
    "dedupeKey" TEXT NOT NULL,
    "paymentId" UUID,
    "providerChargeId" TEXT,
    "details" JSONB NOT NULL,
    "resolvedByUserId" UUID,
    "resolvedAt" TIMESTAMPTZ(3),
    "resolutionNote" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ReconciliationIssue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Refund_paymentId_key" ON "Refund"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "Refund_ledgerTransactionId_key" ON "Refund"("ledgerTransactionId");

-- CreateIndex
CREATE INDEX "Refund_status_createdAt_idx" ON "Refund"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Chargeback_paymentId_key" ON "Chargeback"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "Chargeback_ledgerTransactionId_key" ON "Chargeback"("ledgerTransactionId");

-- CreateIndex
CREATE INDEX "Chargeback_occurredAt_idx" ON "Chargeback"("occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReconciliationIssue_dedupeKey_key" ON "ReconciliationIssue"("dedupeKey");

-- CreateIndex
CREATE INDEX "ReconciliationIssue_status_createdAt_idx" ON "ReconciliationIssue"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_ledgerTransactionId_fkey" FOREIGN KEY ("ledgerTransactionId") REFERENCES "LedgerTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chargeback" ADD CONSTRAINT "Chargeback_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Chargeback" ADD CONSTRAINT "Chargeback_ledgerTransactionId_fkey" FOREIGN KEY ("ledgerTransactionId") REFERENCES "LedgerTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationIssue" ADD CONSTRAINT "ReconciliationIssue_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationIssue" ADD CONSTRAINT "ReconciliationIssue_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------
-- Regras escritas à mão (T7). Os valores novos dos enums não podem ser usados na mesma
-- transação em que foram criados: as comparações de estado da cobrança usam texto.
-- ---------------------------------------------------------------------------------------

-- Cobrança: reembolsada e contestada continuam tendo data, taxa e lançamentos da confirmação.
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_confirmed_check";
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_late_check";
ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_confirmed_check" CHECK (
    ("status"::text IN ('CONFIRMED', 'REFUNDED', 'CHARGED_BACK')) = (
      "confirmedAt" IS NOT NULL AND "providerFeeCents" IS NOT NULL
      AND "ledgerTransactionId" IS NOT NULL
    )
  ),
  ADD CONSTRAINT "Payment_late_check"
    CHECK (NOT "lateConfirmation" OR "status"::text IN ('CONFIRMED', 'REFUNDED', 'CHARGED_BACK')),
  ADD CONSTRAINT "Payment_surplus_check"
    CHECK (NOT "surplus" OR "status"::text IN ('CONFIRMED', 'REFUNDED', 'CHARGED_BACK')),
  ADD CONSTRAINT "Payment_refunded_check"
    CHECK (("status"::text = 'REFUNDED') = ("refundedAt" IS NOT NULL)),
  ADD CONSTRAINT "Payment_charged_back_check"
    CHECK (("status"::text = 'CHARGED_BACK') = ("chargedBackAt" IS NOT NULL));

-- Reembolso: valor positivo; concluído só com data e lançamentos; quem pediu e por quê.
ALTER TABLE "Refund"
  ADD CONSTRAINT "Refund_amount_check" CHECK ("amountCents" > 0),
  ADD CONSTRAINT "Refund_succeeded_check" CHECK (
    ("status" = 'SUCCEEDED') = ("completedAt" IS NOT NULL AND "ledgerTransactionId" IS NOT NULL)
  ),
  ADD CONSTRAINT "Refund_failed_check" CHECK ("status" <> 'FAILED' OR "failureReason" IS NOT NULL),
  ADD CONSTRAINT "Refund_note_check" CHECK ("note" IS NULL OR char_length("note") BETWEEN 1 AND 500),
  ADD CONSTRAINT "Refund_requester_check" CHECK (
    ("reason" NOT IN ('FIRST_CHARGE_WINDOW', 'ADMIN_GRANTED') OR "requestedByUserId" IS NOT NULL)
    AND ("reason" <> 'ADMIN_GRANTED' OR "note" IS NOT NULL)
  );

-- Reembolso integral: o valor e o modo (teste) são os da cobrança, e a cobrança foi paga.
-- Depois de criado, só o andamento muda: pedido → concluído ou recusado; recusado → pedido.
CREATE FUNCTION public.pc_refund_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  pay record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT "amountCents", "isTest", "status"::text AS status INTO pay
      FROM "Payment" WHERE "id" = NEW."paymentId";
    IF pay."amountCents" <> NEW."amountCents" OR pay."isTest" <> NEW."isTest" THEN
      RAISE EXCEPTION 'reembolso % não confere com a cobrança', NEW."id"
        USING ERRCODE = 'check_violation';
    END IF;
    IF pay.status <> 'CONFIRMED' THEN
      RAISE EXCEPTION 'só cobrança confirmada pode ser reembolsada'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."paymentId" <> OLD."paymentId" OR NEW."reason" <> OLD."reason"
     OR NEW."amountCents" <> OLD."amountCents" OR NEW."isTest" <> OLD."isTest"
     OR NEW."requestedByUserId" IS DISTINCT FROM OLD."requestedByUserId"
     OR NEW."note" IS DISTINCT FROM OLD."note" OR NEW."createdAt" <> OLD."createdAt"
     OR (OLD."ledgerTransactionId" IS NOT NULL
         AND NEW."ledgerTransactionId" IS DISTINCT FROM OLD."ledgerTransactionId") THEN
    RAISE EXCEPTION 'dados do reembolso % não mudam', OLD."id" USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (
       (OLD."status" = 'REQUESTED' AND NEW."status" IN ('SUCCEEDED', 'FAILED'))
       OR (OLD."status" = 'FAILED' AND NEW."status" = 'REQUESTED')
     ) THEN
    RAISE EXCEPTION 'reembolso % não vai de % para %', OLD."id", OLD."status", NEW."status"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER refund_guard BEFORE INSERT OR UPDATE ON "Refund"
  FOR EACH ROW EXECUTE FUNCTION public.pc_refund_guard();
CREATE TRIGGER refund_no_delete BEFORE DELETE ON "Refund"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER refund_no_truncate BEFORE TRUNCATE ON "Refund"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();

-- Contestação: registro imutável, com o valor da cobrança.
ALTER TABLE "Chargeback" ADD CONSTRAINT "Chargeback_amount_check" CHECK ("amountCents" > 0);
CREATE TRIGGER chargeback_no_update BEFORE UPDATE ON "Chargeback"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER chargeback_no_delete BEFORE DELETE ON "Chargeback"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER chargeback_no_truncate BEFORE TRUNCATE ON "Chargeback"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();

-- Divergência: resolvida só com quem, quando e nota; o que foi encontrado não muda.
ALTER TABLE "ReconciliationIssue"
  ADD CONSTRAINT "ReconciliationIssue_resolved_check" CHECK (
    ("status" = 'RESOLVED') = (
      "resolvedAt" IS NOT NULL AND "resolvedByUserId" IS NOT NULL AND "resolutionNote" IS NOT NULL
    )
  ),
  ADD CONSTRAINT "ReconciliationIssue_note_check"
    CHECK ("resolutionNote" IS NULL OR char_length("resolutionNote") BETWEEN 1 AND 500),
  ADD CONSTRAINT "ReconciliationIssue_dedupeKey_check"
    CHECK (char_length("dedupeKey") BETWEEN 1 AND 300);

CREATE FUNCTION public.pc_reconciliation_issue_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."kind" <> OLD."kind" OR NEW."dedupeKey" <> OLD."dedupeKey"
     OR NEW."paymentId" IS DISTINCT FROM OLD."paymentId"
     OR NEW."providerChargeId" IS DISTINCT FROM OLD."providerChargeId"
     OR NEW."details" <> OLD."details" OR NEW."createdAt" <> OLD."createdAt"
     OR OLD."status" = 'RESOLVED' THEN
    RAISE EXCEPTION 'divergência % não muda depois de registrada ou resolvida', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER reconciliation_issue_guard BEFORE UPDATE ON "ReconciliationIssue"
  FOR EACH ROW EXECUTE FUNCTION public.pc_reconciliation_issue_guard();
CREATE TRIGGER reconciliation_issue_no_delete BEFORE DELETE ON "ReconciliationIssue"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER reconciliation_issue_no_truncate BEFORE TRUNCATE ON "ReconciliationIssue"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();
