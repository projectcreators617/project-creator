-- CreateTable
CREATE TABLE "OpsAlert" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpsAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OpsAlert_dedupeKey_key" ON "OpsAlert"("dedupeKey");

-- CreateIndex
CREATE INDEX "OpsAlert_createdAt_idx" ON "OpsAlert"("createdAt");


-- Alertas são registro: não mudam nem somem.
CREATE FUNCTION "ops_alert_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Alertas operacionais não são alterados nem apagados';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "OpsAlert_immutable"
  BEFORE UPDATE OR DELETE ON "OpsAlert"
  FOR EACH ROW EXECUTE FUNCTION "ops_alert_immutable"();
