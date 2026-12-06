-- CreateEnum
CREATE TYPE "PersonType" AS ENUM ('INDIVIDUAL', 'COMPANY');

-- CreateEnum
CREATE TYPE "PixKeyType" AS ENUM ('CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP');

-- CreateEnum
CREATE TYPE "PayoutStatus" AS ENUM ('REQUESTED', 'APPROVED', 'PROCESSING', 'PAID', 'FAILED', 'REJECTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LedgerTransactionKind" ADD VALUE 'BALANCE_RELEASE';
ALTER TYPE "LedgerTransactionKind" ADD VALUE 'PAYOUT_RESERVE';
ALTER TYPE "LedgerTransactionKind" ADD VALUE 'PAYOUT_SETTLE';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'CREATOR_BALANCE_RELEASED';
ALTER TYPE "NotificationType" ADD VALUE 'PAYOUT_PAID';
ALTER TYPE "NotificationType" ADD VALUE 'PAYOUT_FAILED';
ALTER TYPE "NotificationType" ADD VALUE 'PAYOUT_REJECTED';
ALTER TYPE "NotificationType" ADD VALUE 'PAYOUT_ACCOUNT_CHANGED';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "balanceReleasedAt" TIMESTAMPTZ(3),
ADD COLUMN     "releaseTransactionId" UUID;

-- CreateTable
CREATE TABLE "PayoutAccount" (
    "id" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "personType" "PersonType" NOT NULL,
    "holderName" TEXT NOT NULL,
    "documentEncrypted" TEXT NOT NULL,
    "documentMasked" TEXT NOT NULL,
    "pixKeyType" "PixKeyType" NOT NULL,
    "pixKeyEncrypted" TEXT NOT NULL,
    "pixKeyMasked" TEXT NOT NULL,
    "keyCheck" TEXT NOT NULL,
    "isTest" BOOLEAN NOT NULL,
    "createdByUserId" UUID NOT NULL,
    "replacedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayoutAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payout" (
    "id" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "payoutAccountId" UUID NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "status" "PayoutStatus" NOT NULL DEFAULT 'REQUESTED',
    "isTest" BOOLEAN NOT NULL,
    "provider" TEXT NOT NULL,
    "providerPayoutId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "requestedByUserId" UUID NOT NULL,
    "decidedByUserId" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "rejectionReason" TEXT,
    "failureReason" TEXT,
    "paidAt" TIMESTAMPTZ(3),
    "failedAt" TIMESTAMPTZ(3),
    "reserveTransactionId" UUID NOT NULL,
    "settleTransactionId" UUID,
    "releaseTransactionId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Payout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PayoutAccount_creatorId_createdAt_idx" ON "PayoutAccount"("creatorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Payout_reserveTransactionId_key" ON "Payout"("reserveTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "Payout_settleTransactionId_key" ON "Payout"("settleTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "Payout_releaseTransactionId_key" ON "Payout"("releaseTransactionId");

-- CreateIndex
CREATE INDEX "Payout_creatorId_createdAt_idx" ON "Payout"("creatorId", "createdAt");

-- CreateIndex
CREATE INDEX "Payout_status_createdAt_idx" ON "Payout"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Payout_provider_providerPayoutId_key" ON "Payout"("provider", "providerPayoutId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_releaseTransactionId_key" ON "Payment"("releaseTransactionId");

-- CreateIndex
CREATE INDEX "Payment_status_balanceReleasedAt_confirmedAt_idx" ON "Payment"("status", "balanceReleasedAt", "confirmedAt");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_releaseTransactionId_fkey" FOREIGN KEY ("releaseTransactionId") REFERENCES "LedgerTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutAccount" ADD CONSTRAINT "PayoutAccount_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutAccount" ADD CONSTRAINT "PayoutAccount_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_payoutAccountId_fkey" FOREIGN KEY ("payoutAccountId") REFERENCES "PayoutAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_decidedByUserId_fkey" FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_reserveTransactionId_fkey" FOREIGN KEY ("reserveTransactionId") REFERENCES "LedgerTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_settleTransactionId_fkey" FOREIGN KEY ("settleTransactionId") REFERENCES "LedgerTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_releaseTransactionId_fkey" FOREIGN KEY ("releaseTransactionId") REFERENCES "LedgerTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ============================================================================
-- Regras escritas à mão (T8, §10.7). Enums novos comparados como texto.
-- ============================================================================

-- Liberação do saldo: data e lançamento juntos, só em cobrança confirmada; feita uma vez.
ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_release_check"
    CHECK (("balanceReleasedAt" IS NULL) = ("releaseTransactionId" IS NULL)),
  ADD CONSTRAINT "Payment_release_confirmed_check"
    CHECK ("balanceReleasedAt" IS NULL OR "confirmedAt" IS NOT NULL);

CREATE FUNCTION public.pc_payment_release_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."releaseTransactionId" IS NOT NULL AND (
       NEW."releaseTransactionId" IS DISTINCT FROM OLD."releaseTransactionId"
       OR NEW."balanceReleasedAt" IS DISTINCT FROM OLD."balanceReleasedAt") THEN
    RAISE EXCEPTION 'liberação do saldo da cobrança % não muda', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."releaseTransactionId" IS NULL AND NEW."releaseTransactionId" IS NOT NULL
     AND NEW."status"::text <> 'CONFIRMED' THEN
    RAISE EXCEPTION 'só cobrança confirmada tem o saldo liberado' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER payment_release_guard BEFORE UPDATE ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION public.pc_payment_release_guard();

-- Dados de recebimento: um atual por criador; nunca editados nem apagados (só substituídos).
CREATE UNIQUE INDEX "PayoutAccount_one_current_per_creator"
  ON "PayoutAccount" ("creatorId") WHERE "replacedAt" IS NULL;

ALTER TABLE "PayoutAccount"
  ADD CONSTRAINT "PayoutAccount_holder_check"
    CHECK (char_length("holderName") BETWEEN 2 AND 200),
  ADD CONSTRAINT "PayoutAccount_masked_check"
    CHECK (char_length("documentMasked") BETWEEN 1 AND 40 AND char_length("pixKeyMasked") BETWEEN 1 AND 100),
  ADD CONSTRAINT "PayoutAccount_key_check_check" CHECK ("keyCheck" IN ('SANDBOX')),
  -- Chave CPF só para pessoa física e CNPJ só para jurídica (a chave é do titular, D35).
  ADD CONSTRAINT "PayoutAccount_key_person_check" CHECK (
    NOT ("pixKeyType" = 'CPF' AND "personType" <> 'INDIVIDUAL')
    AND NOT ("pixKeyType" = 'CNPJ' AND "personType" <> 'COMPANY')
  );

CREATE FUNCTION public.pc_payout_account_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."replacedAt" IS NOT NULL OR NEW."replacedAt" IS NULL
     OR (to_jsonb(NEW) - 'replacedAt') <> (to_jsonb(OLD) - 'replacedAt') THEN
    RAISE EXCEPTION 'dados de recebimento % não mudam: cadastre novos', OLD."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER payout_account_guard BEFORE UPDATE ON "PayoutAccount"
  FOR EACH ROW EXECUTE FUNCTION public.pc_payout_account_guard();
CREATE TRIGGER payout_account_no_delete BEFORE DELETE ON "PayoutAccount"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER payout_account_no_truncate BEFORE TRUNCATE ON "PayoutAccount"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();

-- Repasse: um aberto por criador; cada estado com seus dados; valor reservado desde o pedido.
CREATE UNIQUE INDEX "Payout_one_open_per_creator"
  ON "Payout" ("creatorId") WHERE "status" IN ('REQUESTED', 'APPROVED', 'PROCESSING');

ALTER TABLE "Payout"
  ADD CONSTRAINT "Payout_amount_check" CHECK ("amountCents" > 0),
  ADD CONSTRAINT "Payout_decided_check" CHECK (
    ("status" = 'REQUESTED') = ("decidedAt" IS NULL AND "decidedByUserId" IS NULL)
  ),
  ADD CONSTRAINT "Payout_paid_check" CHECK (
    ("status" = 'PAID') = ("paidAt" IS NOT NULL AND "settleTransactionId" IS NOT NULL)
  ),
  ADD CONSTRAINT "Payout_settle_check" CHECK (("settleTransactionId" IS NULL) = ("paidAt" IS NULL)),
  ADD CONSTRAINT "Payout_released_check" CHECK (
    ("status" IN ('REJECTED', 'FAILED')) = ("releaseTransactionId" IS NOT NULL)
  ),
  ADD CONSTRAINT "Payout_rejected_check" CHECK (
    ("status" = 'REJECTED') = ("rejectionReason" IS NOT NULL)
    AND ("rejectionReason" IS NULL OR char_length("rejectionReason") BETWEEN 10 AND 500)
  ),
  ADD CONSTRAINT "Payout_failed_check" CHECK (
    ("status" = 'FAILED') = ("failedAt" IS NOT NULL AND "failureReason" IS NOT NULL)
  );

CREATE FUNCTION public.pc_payout_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  account record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT "creatorId", "replacedAt" INTO account
      FROM "PayoutAccount" WHERE "id" = NEW."payoutAccountId";
    IF account."creatorId" <> NEW."creatorId" OR account."replacedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'repasse só para os dados de recebimento atuais do próprio criador'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."status" <> 'REQUESTED' THEN
      RAISE EXCEPTION 'repasse começa pedido' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."creatorId" <> OLD."creatorId" OR NEW."payoutAccountId" <> OLD."payoutAccountId"
     OR NEW."amountCents" <> OLD."amountCents" OR NEW."currency" <> OLD."currency"
     OR NEW."isTest" <> OLD."isTest" OR NEW."provider" <> OLD."provider"
     OR NEW."requestedByUserId" <> OLD."requestedByUserId"
     OR NEW."reserveTransactionId" <> OLD."reserveTransactionId"
     OR NEW."createdAt" <> OLD."createdAt"
     OR (OLD."providerPayoutId" IS NOT NULL
         AND NEW."providerPayoutId" IS DISTINCT FROM OLD."providerPayoutId")
     OR (OLD."decidedAt" IS NOT NULL AND (NEW."decidedAt" IS DISTINCT FROM OLD."decidedAt"
         OR NEW."decidedByUserId" IS DISTINCT FROM OLD."decidedByUserId")) THEN
    RAISE EXCEPTION 'dados do repasse % não mudam', OLD."id" USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" IN ('PAID', 'FAILED', 'REJECTED') THEN
    RAISE EXCEPTION 'repasse % já terminou (%)', OLD."id", OLD."status"
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" <> OLD."status" AND NOT (
       (OLD."status" = 'REQUESTED' AND NEW."status" IN ('APPROVED', 'REJECTED'))
       OR (OLD."status" = 'APPROVED' AND NEW."status" IN ('PROCESSING', 'PAID', 'FAILED'))
       OR (OLD."status" = 'PROCESSING' AND NEW."status" IN ('PAID', 'FAILED'))
     ) THEN
    RAISE EXCEPTION 'repasse % não vai de % para %', OLD."id", OLD."status", NEW."status"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER payout_guard BEFORE INSERT OR UPDATE ON "Payout"
  FOR EACH ROW EXECUTE FUNCTION public.pc_payout_guard();
CREATE TRIGGER payout_no_delete BEFORE DELETE ON "Payout"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER payout_no_truncate BEFORE TRUNCATE ON "Payout"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();
