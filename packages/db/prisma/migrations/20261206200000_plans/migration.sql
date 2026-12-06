-- Planos de assinatura (§9.1).

-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('MONTHLY');

-- CreateTable
CREATE TABLE "Plan" (
    "id" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "benefits" TEXT[],
    "status" "PlanStatus" NOT NULL DEFAULT 'ACTIVE',
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanPrice" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "interval" "BillingInterval" NOT NULL DEFAULT 'MONTHLY',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanPrice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Plan_creatorId_status_position_idx" ON "Plan"("creatorId", "status", "position");

-- CreateIndex
CREATE INDEX "PlanPrice_planId_createdAt_idx" ON "PlanPrice"("planId", "createdAt");

-- AddForeignKey
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanPrice" ADD CONSTRAINT "PlanPrice_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- CHECKs escritos à mão ------------------------------------------------------------------

-- Itens de benefício: cada um com 1 a 120 caracteres (sem só espaços).
CREATE FUNCTION public.pc_plan_benefits_ok(items text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(bool_and(char_length(btrim(item)) BETWEEN 1 AND 120), true)
  FROM unnest(items) AS item
$$;

ALTER TABLE "Plan" ADD CONSTRAINT "Plan_name_chk"
  CHECK (char_length(btrim("name")) BETWEEN 1 AND 60);
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_description_chk"
  CHECK ("description" IS NULL OR char_length("description") BETWEEN 1 AND 500);
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_benefits_chk"
  CHECK (coalesce(cardinality("benefits"), 0) <= 20 AND public.pc_plan_benefits_ok("benefits"));
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_position_chk" CHECK ("position" >= 0);

-- Preço sempre positivo, em centavos de real.
ALTER TABLE "PlanPrice" ADD CONSTRAINT "PlanPrice_amount_chk" CHECK ("amountCents" > 0);
ALTER TABLE "PlanPrice" ADD CONSTRAINT "PlanPrice_currency_chk" CHECK ("currency" = 'BRL');

-- Preço imutável e plano nunca apagado: assinaturas e pagamentos apontam para eles.
CREATE FUNCTION public.pc_block_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% não permite % (registro protegido)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER plan_price_immutable
  BEFORE UPDATE OR DELETE ON "PlanPrice"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER plan_price_no_truncate
  BEFORE TRUNCATE ON "PlanPrice"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER plan_no_delete
  BEFORE DELETE ON "Plan"
  FOR EACH ROW EXECUTE FUNCTION public.pc_block_mutation();
CREATE TRIGGER plan_no_truncate
  BEFORE TRUNCATE ON "Plan"
  FOR EACH STATEMENT EXECUTE FUNCTION public.pc_block_mutation();
