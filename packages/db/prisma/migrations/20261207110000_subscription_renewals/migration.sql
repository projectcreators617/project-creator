-- CreateEnum
CREATE TYPE "SubscriptionNoticeKind" AS ENUM ('ACTIVATED', 'PAYMENT_NOT_CONFIRMED', 'RENEWAL_CHARGE_CREATED', 'PAST_DUE', 'CANCELED', 'EXPIRED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'SUBSCRIPTION_ACTIVATED';
ALTER TYPE "NotificationType" ADD VALUE 'SUBSCRIPTION_PAYMENT_NOT_CONFIRMED';
ALTER TYPE "NotificationType" ADD VALUE 'SUBSCRIPTION_RENEWAL_CHARGE';
ALTER TYPE "NotificationType" ADD VALUE 'SUBSCRIPTION_PAST_DUE';
ALTER TYPE "NotificationType" ADD VALUE 'SUBSCRIPTION_CANCELED';
ALTER TYPE "NotificationType" ADD VALUE 'SUBSCRIPTION_EXPIRED';
ALTER TYPE "NotificationType" ADD VALUE 'CREATOR_NEW_SUBSCRIBER';
ALTER TYPE "NotificationType" ADD VALUE 'CREATOR_SUBSCRIPTION_CANCELED';
ALTER TYPE "NotificationType" ADD VALUE 'CREATOR_SUBSCRIPTION_ENDED';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "periodStart" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "providerPaymentToken" TEXT;

-- CreateTable
CREATE TABLE "SubscriptionNotice" (
    "id" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "kind" "SubscriptionNoticeKind" NOT NULL,
    "paymentId" UUID,
    "emailSentAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionNotice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SubscriptionNotice_emailSentAt_createdAt_idx" ON "SubscriptionNotice"("emailSentAt", "createdAt");

-- CreateIndex
CREATE INDEX "SubscriptionNotice_subscriptionId_idx" ON "SubscriptionNotice"("subscriptionId");

-- AddForeignKey
ALTER TABLE "SubscriptionNotice" ADD CONSTRAINT "SubscriptionNotice_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- --- Regras escritas à mão ------------------------------------------------------------------

-- Token reutilizável só existe para cartão (nunca dado de cartão: só a referência do provedor).
ALTER TABLE "Subscription"
  ADD CONSTRAINT "Subscription_token_only_card" CHECK ("method" = 'CARD' OR "providerPaymentToken" IS NULL);

-- Período da cobrança só em cobrança de assinatura.
ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_period_needs_subscription" CHECK ("periodStart" IS NULL OR "subscriptionId" IS NOT NULL);

-- Cobrança de uma assinatura: mesmo pagador e criador; assinatura e período não mudam.
CREATE OR REPLACE FUNCTION public.pc_payment_subscription_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD."subscriptionId" IS DISTINCT FROM NEW."subscriptionId"
     OR OLD."periodStart" IS DISTINCT FROM NEW."periodStart") THEN
    RAISE EXCEPTION 'A assinatura e o período da cobrança % não mudam.', OLD."id" USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."subscriptionId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "Subscription"
    WHERE "id" = NEW."subscriptionId" AND "subscriberUserId" = NEW."payerUserId"
      AND "creatorId" = NEW."creatorId"
  ) THEN
    RAISE EXCEPTION 'A cobrança não confere com a assinatura.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- Aviso: só a data de envio do e-mail muda, uma vez; nunca é apagado.
CREATE FUNCTION public.pc_subscription_notice_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."subscriptionId" <> OLD."subscriptionId" OR NEW."kind" <> OLD."kind"
     OR NEW."paymentId" IS DISTINCT FROM OLD."paymentId" OR NEW."createdAt" <> OLD."createdAt"
     OR (OLD."emailSentAt" IS NOT NULL AND NEW."emailSentAt" IS DISTINCT FROM OLD."emailSentAt") THEN
    RAISE EXCEPTION 'Aviso % não muda.', OLD."id" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER subscription_notice_guard BEFORE UPDATE ON "SubscriptionNotice"
  FOR EACH ROW EXECUTE FUNCTION public.pc_subscription_notice_guard();
CREATE TRIGGER subscription_notice_no_delete BEFORE DELETE ON "SubscriptionNotice"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER subscription_notice_no_truncate BEFORE TRUNCATE ON "SubscriptionNotice"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();
