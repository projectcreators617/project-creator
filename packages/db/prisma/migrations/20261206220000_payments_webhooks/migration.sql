-- CreateEnum
CREATE TYPE "PaymentType" AS ENUM ('SUBSCRIPTION', 'TIP', 'PPV');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('PIX', 'CARD');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'FAILED', 'EXPIRED', 'CANCELED');

-- CreateEnum
CREATE TYPE "WebhookEventStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SandboxChargeStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELED');

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "payerUserId" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "type" "PaymentType" NOT NULL DEFAULT 'SUBSCRIPTION',
    "method" "PaymentMethod" NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "isTest" BOOLEAN NOT NULL,
    "provider" TEXT NOT NULL,
    "providerChargeId" TEXT,
    "providerFeeCents" INTEGER,
    "pixCopyPaste" TEXT,
    "expiresAt" TIMESTAMPTZ(3),
    "confirmedAt" TIMESTAMPTZ(3),
    "failedAt" TIMESTAMPTZ(3),
    "failureReason" TEXT,
    "lastEventAt" TIMESTAMPTZ(3),
    "lateConfirmation" BOOLEAN NOT NULL DEFAULT false,
    "ledgerTransactionId" UUID,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT,
    "type" TEXT,
    "status" "WebhookEventStatus" NOT NULL,
    "payload" JSONB NOT NULL,
    "occurredAt" TIMESTAMPTZ(3),
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMPTZ(3),
    "note" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyKey" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "responseStatus" INTEGER,
    "responseBody" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "IdempotencyKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SandboxCharge" (
    "id" TEXT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL,
    "status" "SandboxChargeStatus" NOT NULL DEFAULT 'PENDING',
    "externalReference" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SandboxCharge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Payment_ledgerTransactionId_key" ON "Payment"("ledgerTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Payment_payerUserId_createdAt_idx" ON "Payment"("payerUserId", "createdAt");

-- CreateIndex
CREATE INDEX "Payment_creatorId_status_createdAt_idx" ON "Payment"("creatorId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Payment_status_expiresAt_idx" ON "Payment"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_provider_providerChargeId_key" ON "Payment"("provider", "providerChargeId");

-- CreateIndex
CREATE INDEX "WebhookEvent_status_receivedAt_idx" ON "WebhookEvent"("status", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_provider_eventId_key" ON "WebhookEvent"("provider", "eventId");

-- CreateIndex
CREATE INDEX "IdempotencyKey_expiresAt_idx" ON "IdempotencyKey"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyKey_userId_scope_key_key" ON "IdempotencyKey"("userId", "scope", "key");

-- CreateIndex
CREATE UNIQUE INDEX "SandboxCharge_idempotencyKey_key" ON "SandboxCharge"("idempotencyKey");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_payerUserId_fkey" FOREIGN KEY ("payerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_ledgerTransactionId_fkey" FOREIGN KEY ("ledgerTransactionId") REFERENCES "LedgerTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdempotencyKey" ADD CONSTRAINT "IdempotencyKey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------
-- Escrito à mão: regras que o Prisma não representa.
-- ---------------------------------------------------------------------------------------

ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_amount_check" CHECK ("amountCents" > 0),
  ADD CONSTRAINT "Payment_currency_check" CHECK ("currency" = 'BRL'),
  ADD CONSTRAINT "Payment_fee_check"
    CHECK ("providerFeeCents" IS NULL OR "providerFeeCents" BETWEEN 0 AND "amountCents"),
  ADD CONSTRAINT "Payment_idempotencyKey_check"
    CHECK (char_length("idempotencyKey") BETWEEN 1 AND 200),
  -- Confirmado só com data, taxa real e lançamentos no ledger, na mesma transação.
  ADD CONSTRAINT "Payment_confirmed_check" CHECK (
    ("status" = 'CONFIRMED') = (
      "confirmedAt" IS NOT NULL AND "providerFeeCents" IS NOT NULL
      AND "ledgerTransactionId" IS NOT NULL
    )
  ),
  ADD CONSTRAINT "Payment_failed_check" CHECK (("status" = 'FAILED') = ("failedAt" IS NOT NULL)),
  ADD CONSTRAINT "Payment_late_check" CHECK (NOT "lateConfirmation" OR "status" = 'CONFIRMED');

-- Cobrança nunca some (histórico financeiro).
CREATE TRIGGER payment_no_delete BEFORE DELETE ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER payment_no_truncate BEFORE TRUNCATE ON "Payment"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();

-- Aviso recebido: rejeitado não tem id de evento; aceito sempre tem id e tipo.
ALTER TABLE "WebhookEvent"
  ADD CONSTRAINT "WebhookEvent_identity_check" CHECK (
    ("status" = 'REJECTED') = ("eventId" IS NULL)
    AND ("eventId" IS NULL OR "type" IS NOT NULL)
  ),
  ADD CONSTRAINT "WebhookEvent_processed_check" CHECK (
    ("status" IN ('PROCESSED', 'IGNORED')) = ("processedAt" IS NOT NULL)
  );

-- O que o provedor enviou não muda; só o resultado do processamento.
CREATE FUNCTION public.pc_webhook_event_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."provider" IS DISTINCT FROM OLD."provider"
     OR NEW."eventId" IS DISTINCT FROM OLD."eventId"
     OR NEW."type" IS DISTINCT FROM OLD."type"
     OR NEW."payload" IS DISTINCT FROM OLD."payload"
     OR NEW."occurredAt" IS DISTINCT FROM OLD."occurredAt"
     OR NEW."receivedAt" IS DISTINCT FROM OLD."receivedAt" THEN
    RAISE EXCEPTION 'WebhookEvent: o conteúdo recebido não muda (registro protegido)'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER webhook_event_guard BEFORE UPDATE ON "WebhookEvent"
  FOR EACH ROW EXECUTE FUNCTION public.pc_webhook_event_guard();
CREATE TRIGGER webhook_event_no_delete BEFORE DELETE ON "WebhookEvent"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER webhook_event_no_truncate BEFORE TRUNCATE ON "WebhookEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();

ALTER TABLE "IdempotencyKey"
  ADD CONSTRAINT "IdempotencyKey_key_check" CHECK ("key" ~ '^[A-Za-z0-9_-]{8,100}$'),
  ADD CONSTRAINT "IdempotencyKey_hash_check" CHECK ("requestHash" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "IdempotencyKey_response_check" CHECK (
    ("responseStatus" IS NULL) = ("responseBody" IS NULL)
  );

ALTER TABLE "SandboxCharge"
  ADD CONSTRAINT "SandboxCharge_amount_check" CHECK ("amountCents" > 0),
  ADD CONSTRAINT "SandboxCharge_fee_check" CHECK ("feeCents" BETWEEN 0 AND "amountCents"),
  ADD CONSTRAINT "SandboxCharge_id_check" CHECK ("id" LIKE 'sbx_ch_%');
