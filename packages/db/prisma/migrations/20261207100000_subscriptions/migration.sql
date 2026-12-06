-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('PENDING_PAYMENT', 'ACTIVE', 'PAST_DUE', 'CANCELED_AT_PERIOD_END', 'EXPIRED', 'REFUNDED', 'CHARGEBACK');

-- CreateEnum
CREATE TYPE "SubscriptionEventSource" AS ENUM ('PAYMENT', 'USER', 'SYSTEM', 'ADMIN');

-- AlterEnum
ALTER TYPE "PostVisibility" ADD VALUE 'PLANS';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "subscriptionId" UUID;

-- CreateTable
CREATE TABLE "PostPlan" (
    "postId" UUID NOT NULL,
    "planId" UUID NOT NULL,

    CONSTRAINT "PostPlan_pkey" PRIMARY KEY ("postId","planId")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" UUID NOT NULL,
    "subscriberUserId" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "planPriceId" UUID NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "interval" "BillingInterval" NOT NULL DEFAULT 'MONTHLY',
    "method" "PaymentMethod" NOT NULL,
    "isTest" BOOLEAN NOT NULL,
    "currentPeriodStart" TIMESTAMPTZ(3),
    "currentPeriodEnd" TIMESTAMPTZ(3),
    "activatedAt" TIMESTAMPTZ(3),
    "canceledAt" TIMESTAMPTZ(3),
    "endedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionEvent" (
    "id" UUID NOT NULL,
    "subscriptionId" UUID NOT NULL,
    "fromStatus" "SubscriptionStatus",
    "toStatus" "SubscriptionStatus" NOT NULL,
    "reason" TEXT NOT NULL,
    "source" "SubscriptionEventSource" NOT NULL,
    "sourceId" TEXT,
    "actorUserId" UUID,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PostPlan_planId_idx" ON "PostPlan"("planId");

-- CreateIndex
CREATE INDEX "Subscription_subscriberUserId_status_idx" ON "Subscription"("subscriberUserId", "status");

-- CreateIndex
CREATE INDEX "Subscription_creatorId_status_idx" ON "Subscription"("creatorId", "status");

-- CreateIndex
CREATE INDEX "Subscription_status_currentPeriodEnd_idx" ON "Subscription"("status", "currentPeriodEnd");

-- CreateIndex
CREATE INDEX "SubscriptionEvent_subscriptionId_createdAt_idx" ON "SubscriptionEvent"("subscriptionId", "createdAt");

-- CreateIndex
CREATE INDEX "Payment_subscriptionId_createdAt_idx" ON "Payment"("subscriptionId", "createdAt");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostPlan" ADD CONSTRAINT "PostPlan_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostPlan" ADD CONSTRAINT "PostPlan_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_subscriberUserId_fkey" FOREIGN KEY ("subscriberUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_planPriceId_fkey" FOREIGN KEY ("planPriceId") REFERENCES "PlanPrice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionEvent" ADD CONSTRAINT "SubscriptionEvent_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- --- Regras escritas à mão (§9) -------------------------------------------------------------

-- Uma assinatura por usuário e criador enquanto não terminar (§9.1, §17).
CREATE UNIQUE INDEX "Subscription_one_open_per_creator"
  ON "Subscription"("subscriberUserId", "creatorId")
  WHERE "status" IN ('PENDING_PAYMENT', 'ACTIVE', 'PAST_DUE', 'CANCELED_AT_PERIOD_END');

ALTER TABLE "Subscription"
  ADD CONSTRAINT "Subscription_amount_positive" CHECK ("amountCents" > 0),
  ADD CONSTRAINT "Subscription_currency_brl" CHECK ("currency" = 'BRL'),
  -- Com acesso: período definido e já ativada alguma vez.
  ADD CONSTRAINT "Subscription_period_when_running" CHECK (
    "status" NOT IN ('ACTIVE', 'PAST_DUE', 'CANCELED_AT_PERIOD_END')
    OR ("currentPeriodStart" IS NOT NULL AND "currentPeriodEnd" IS NOT NULL
        AND "currentPeriodEnd" > "currentPeriodStart" AND "activatedAt" IS NOT NULL)
  ),
  -- Aguardando a primeira cobrança: ainda sem período.
  ADD CONSTRAINT "Subscription_pending_without_period" CHECK (
    "status" <> 'PENDING_PAYMENT'
    OR ("currentPeriodStart" IS NULL AND "currentPeriodEnd" IS NULL AND "activatedAt" IS NULL)
  ),
  ADD CONSTRAINT "Subscription_canceled_has_date" CHECK (
    "status" <> 'CANCELED_AT_PERIOD_END' OR "canceledAt" IS NOT NULL
  ),
  ADD CONSTRAINT "Subscription_ended_iff_terminal" CHECK (
    ("status" IN ('EXPIRED', 'REFUNDED', 'CHARGEBACK')) = ("endedAt" IS NOT NULL)
  );

-- Coerência na criação: plano do criador, preço do plano e ninguém assina a si mesmo (§10.4).
-- Depois de criada, a assinatura não troca de dono, criador, plano, preço nem modo.
CREATE FUNCTION public.pc_subscription_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."subscriberUserId" <> OLD."subscriberUserId" OR NEW."creatorId" <> OLD."creatorId"
       OR NEW."planId" <> OLD."planId" OR NEW."planPriceId" <> OLD."planPriceId"
       OR NEW."amountCents" <> OLD."amountCents" OR NEW."currency" <> OLD."currency"
       OR NEW."isTest" <> OLD."isTest" OR NEW."createdAt" <> OLD."createdAt" THEN
      RAISE EXCEPTION 'Dados contratados da assinatura % não mudam.', OLD."id"
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "Plan" WHERE "id" = NEW."planId" AND "creatorId" = NEW."creatorId") THEN
    RAISE EXCEPTION 'O plano não é deste criador.' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "PlanPrice"
    WHERE "id" = NEW."planPriceId" AND "planId" = NEW."planId" AND "amountCents" = NEW."amountCents"
  ) THEN
    RAISE EXCEPTION 'O preço não é deste plano.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM "CreatorProfile" WHERE "id" = NEW."creatorId" AND "userId" = NEW."subscriberUserId") THEN
    RAISE EXCEPTION 'Criador não assina a si mesmo.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER subscription_guard BEFORE INSERT OR UPDATE ON "Subscription"
  FOR EACH ROW EXECUTE FUNCTION public.pc_subscription_guard();
CREATE TRIGGER subscription_no_delete BEFORE DELETE ON "Subscription"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER subscription_no_truncate BEFORE TRUNCATE ON "Subscription"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();

-- Histórico imutável.
CREATE TRIGGER subscription_event_immutable BEFORE UPDATE OR DELETE ON "SubscriptionEvent"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER subscription_event_no_truncate BEFORE TRUNCATE ON "SubscriptionEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();

-- Cobrança de uma assinatura: mesmo pagador, mesmo criador e, uma vez ligada, não muda.
CREATE FUNCTION public.pc_payment_subscription_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."subscriptionId" IS DISTINCT FROM NEW."subscriptionId" THEN
    RAISE EXCEPTION 'A assinatura da cobrança % não muda.', OLD."id" USING ERRCODE = 'check_violation';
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
CREATE TRIGGER payment_subscription_guard BEFORE INSERT OR UPDATE ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION public.pc_payment_subscription_guard();

-- Post só libera para planos do próprio criador.
CREATE FUNCTION public.pc_post_plan_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "Post" p JOIN "Plan" pl ON pl."creatorId" = p."creatorId"
    WHERE p."id" = NEW."postId" AND pl."id" = NEW."planId"
  ) THEN
    RAISE EXCEPTION 'O plano não é do criador do post.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER post_plan_guard BEFORE INSERT OR UPDATE ON "PostPlan"
  FOR EACH ROW EXECUTE FUNCTION public.pc_post_plan_guard();
