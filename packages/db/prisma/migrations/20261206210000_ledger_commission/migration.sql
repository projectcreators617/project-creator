-- CreateEnum
CREATE TYPE "CommissionScope" AS ENUM ('GLOBAL', 'CREATOR');

-- CreateEnum
CREATE TYPE "LedgerAccountType" AS ENUM ('PROVIDER_CLEARING', 'PLATFORM_REVENUE', 'PROVIDER_FEES', 'REFUNDS', 'CHARGEBACKS', 'CREATOR_PENDING', 'CREATOR_AVAILABLE', 'CREATOR_PAID_OUT');

-- CreateEnum
CREATE TYPE "LedgerTransactionKind" AS ENUM ('PAYMENT_CAPTURED', 'REVERSAL');

-- CreateTable
CREATE TABLE "CommissionRule" (
    "id" UUID NOT NULL,
    "scope" "CommissionScope" NOT NULL,
    "creatorId" UUID,
    "basisPoints" INTEGER,
    "effectiveFrom" TIMESTAMPTZ(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommissionRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerAccount" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "type" "LedgerAccountType" NOT NULL,
    "creatorId" UUID,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerTransaction" (
    "id" UUID NOT NULL,
    "kind" "LedgerTransactionKind" NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "reversesId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" UUID NOT NULL,
    "transactionId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RevenueSplit" (
    "id" UUID NOT NULL,
    "transactionId" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "grossCents" INTEGER NOT NULL,
    "providerFeeCents" INTEGER NOT NULL,
    "commissionBasisPoints" INTEGER NOT NULL,
    "commissionCents" INTEGER NOT NULL,
    "creatorNetCents" INTEGER NOT NULL,
    "commissionRuleId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RevenueSplit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CommissionRule_scope_creatorId_effectiveFrom_idx" ON "CommissionRule"("scope", "creatorId", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerAccount_code_key" ON "LedgerAccount"("code");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerTransaction_idempotencyKey_key" ON "LedgerTransaction"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerTransaction_reversesId_key" ON "LedgerTransaction"("reversesId");

-- CreateIndex
CREATE INDEX "LedgerEntry_accountId_createdAt_idx" ON "LedgerEntry"("accountId", "createdAt");

-- CreateIndex
CREATE INDEX "LedgerEntry_transactionId_idx" ON "LedgerEntry"("transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "RevenueSplit_transactionId_key" ON "RevenueSplit"("transactionId");

-- CreateIndex
CREATE INDEX "RevenueSplit_creatorId_createdAt_idx" ON "RevenueSplit"("creatorId", "createdAt");

-- AddForeignKey
ALTER TABLE "CommissionRule" ADD CONSTRAINT "CommissionRule_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionRule" ADD CONSTRAINT "CommissionRule_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerAccount" ADD CONSTRAINT "LedgerAccount_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerTransaction" ADD CONSTRAINT "LedgerTransaction_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "LedgerTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "LedgerTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevenueSplit" ADD CONSTRAINT "RevenueSplit_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "LedgerTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevenueSplit" ADD CONSTRAINT "RevenueSplit_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RevenueSplit" ADD CONSTRAINT "RevenueSplit_commissionRuleId_fkey" FOREIGN KEY ("commissionRuleId") REFERENCES "CommissionRule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------
-- Escrito à mão: regras que o Prisma não representa.
-- ---------------------------------------------------------------------------------------

-- Comissão (D30): pontos-base entre 0 e 10000; global sempre com valor; nulo só remove a
-- exceção de um criador.
ALTER TABLE "CommissionRule"
  ADD CONSTRAINT "CommissionRule_scope_creator_check" CHECK (
    ("scope" = 'GLOBAL' AND "creatorId" IS NULL AND "basisPoints" IS NOT NULL)
    OR ("scope" = 'CREATOR' AND "creatorId" IS NOT NULL)
  ),
  ADD CONSTRAINT "CommissionRule_basisPoints_check"
    CHECK ("basisPoints" IS NULL OR "basisPoints" BETWEEN 0 AND 10000),
  ADD CONSTRAINT "CommissionRule_reason_check" CHECK (char_length("reason") BETWEEN 1 AND 500);

-- Conta: código derivado do tipo e do criador (garante uma conta por tipo e criador).
ALTER TABLE "LedgerAccount"
  ADD CONSTRAINT "LedgerAccount_creator_check" CHECK (
    ("type" IN ('CREATOR_PENDING', 'CREATOR_AVAILABLE', 'CREATOR_PAID_OUT')) = ("creatorId" IS NOT NULL)
  ),
  ADD CONSTRAINT "LedgerAccount_code_check" CHECK (
    "code" = lower("type"::text) || coalesce(':' || "creatorId"::text, '')
  ),
  ADD CONSTRAINT "LedgerAccount_currency_check" CHECK ("currency" = 'BRL');

ALTER TABLE "LedgerTransaction"
  ADD CONSTRAINT "LedgerTransaction_idempotencyKey_check"
    CHECK (char_length("idempotencyKey") BETWEEN 1 AND 200),
  ADD CONSTRAINT "LedgerTransaction_description_check"
    CHECK (char_length("description") BETWEEN 1 AND 300),
  ADD CONSTRAINT "LedgerTransaction_reversal_check"
    CHECK (("kind" = 'REVERSAL') = ("reversesId" IS NOT NULL)),
  ADD CONSTRAINT "LedgerTransaction_not_self_check" CHECK ("reversesId" <> "id");

ALTER TABLE "LedgerEntry"
  ADD CONSTRAINT "LedgerEntry_amount_check" CHECK ("amountCents" <> 0);

-- Divisão (§10.6, D31, D32): bruto = taxa + comissão + líquido, comissão arredondada para
-- baixo, nada negativo.
ALTER TABLE "RevenueSplit"
  ADD CONSTRAINT "RevenueSplit_amounts_check" CHECK (
    "grossCents" > 0 AND "providerFeeCents" >= 0 AND "commissionCents" >= 0
    AND "creatorNetCents" >= 0
  ),
  ADD CONSTRAINT "RevenueSplit_basisPoints_check"
    CHECK ("commissionBasisPoints" BETWEEN 0 AND 10000),
  ADD CONSTRAINT "RevenueSplit_commission_check" CHECK (
    "commissionCents" = ("grossCents"::bigint * "commissionBasisPoints") / 10000
  ),
  ADD CONSTRAINT "RevenueSplit_sum_check" CHECK (
    "grossCents"::bigint = "providerFeeCents"::bigint + "commissionCents" + "creatorNetCents"
  );

-- Imutabilidade: nada disso muda nem some (§10.5: correção é estorno).
CREATE TRIGGER commission_rule_immutable BEFORE UPDATE OR DELETE ON "CommissionRule"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER commission_rule_no_truncate BEFORE TRUNCATE ON "CommissionRule"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER ledger_account_immutable BEFORE UPDATE OR DELETE ON "LedgerAccount"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER ledger_account_no_truncate BEFORE TRUNCATE ON "LedgerAccount"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER ledger_transaction_immutable BEFORE UPDATE OR DELETE ON "LedgerTransaction"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER ledger_transaction_no_truncate BEFORE TRUNCATE ON "LedgerTransaction"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER ledger_entry_immutable BEFORE UPDATE OR DELETE ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER ledger_entry_no_truncate BEFORE TRUNCATE ON "LedgerEntry"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER revenue_split_immutable BEFORE UPDATE OR DELETE ON "RevenueSplit"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER revenue_split_no_truncate BEFORE TRUNCATE ON "RevenueSplit"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();

-- Lançamentos e divisão só entram na MESMA transação de banco que criou o fato: uma
-- transação já gravada não ganha lançamentos depois.
CREATE FUNCTION public.pc_ledger_same_xact() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "LedgerTransaction" t
    WHERE t."id" = NEW."transactionId"
      AND t.xmin::text = (pg_current_xact_id()::text::bigint % 4294967296)::text
  ) THEN
    RAISE EXCEPTION 'transação do ledger % já gravada: corrija por estorno', NEW."transactionId"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ledger_entry_same_xact BEFORE INSERT ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION public.pc_ledger_same_xact();
CREATE TRIGGER revenue_split_same_xact BEFORE INSERT ON "RevenueSplit"
  FOR EACH ROW EXECUTE FUNCTION public.pc_ledger_same_xact();

-- Partidas dobradas (§10.5), conferidas no COMMIT: cada transação tem ao menos dois
-- lançamentos que somam zero; pagamento capturado sempre tem a divisão gravada.
CREATE FUNCTION public.pc_ledger_check_transaction() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  tx_id uuid := CASE WHEN TG_TABLE_NAME = 'LedgerEntry' THEN NEW."transactionId" ELSE NEW."id" END;
  entry_count integer;
  entry_sum bigint;
  tx_kind text;
BEGIN
  SELECT count(*), coalesce(sum("amountCents"), 0) INTO entry_count, entry_sum
    FROM "LedgerEntry" WHERE "transactionId" = tx_id;
  IF entry_count < 2 THEN
    RAISE EXCEPTION 'transação do ledger % precisa de ao menos dois lançamentos', tx_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF entry_sum <> 0 THEN
    RAISE EXCEPTION 'lançamentos da transação % somam % (devem somar zero)', tx_id, entry_sum
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT "kind"::text INTO tx_kind FROM "LedgerTransaction" WHERE "id" = tx_id;
  IF tx_kind = 'PAYMENT_CAPTURED'
     AND NOT EXISTS (SELECT 1 FROM "RevenueSplit" WHERE "transactionId" = tx_id) THEN
    RAISE EXCEPTION 'pagamento % sem divisão de valores', tx_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER ledger_transaction_balanced AFTER INSERT ON "LedgerTransaction"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.pc_ledger_check_transaction();
CREATE CONSTRAINT TRIGGER ledger_entry_balanced AFTER INSERT ON "LedgerEntry"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.pc_ledger_check_transaction();
