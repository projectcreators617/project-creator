-- CreateEnum
CREATE TYPE "ModerationAppealStatus" AS ENUM ('PENDING', 'UPHELD', 'REVERSED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'MODERATION_APPEAL_DECIDED';

-- CreateTable
CREATE TABLE "ModerationAppeal" (
    "id" UUID NOT NULL,
    "reportId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ModerationAppealStatus" NOT NULL DEFAULT 'PENDING',
    "decidedByUserId" UUID,
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModerationAppeal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ModerationAppeal_reportId_key" ON "ModerationAppeal"("reportId");

-- CreateIndex
CREATE INDEX "ModerationAppeal_status_createdAt_idx" ON "ModerationAppeal"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "ModerationAppeal" ADD CONSTRAINT "ModerationAppeal_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "Report"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModerationAppeal" ADD CONSTRAINT "ModerationAppeal_decidedByUserId_fkey" FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Motivo com tamanho útil; decisão completa (quem, quando, nota) só fora de PENDING.
ALTER TABLE "ModerationAppeal" ADD CONSTRAINT "ModerationAppeal_reason_check"
  CHECK (char_length(btrim("reason")) BETWEEN 10 AND 2000);
ALTER TABLE "ModerationAppeal" ADD CONSTRAINT "ModerationAppeal_decision_check" CHECK (
  ("status" = 'PENDING' AND "decidedByUserId" IS NULL AND "decidedAt" IS NULL AND "decisionNote" IS NULL)
  OR ("status" <> 'PENDING' AND "decidedByUserId" IS NOT NULL AND "decidedAt" IS NOT NULL
      AND char_length(btrim("decisionNote")) BETWEEN 3 AND 2000)
);

-- §15.2: a contestação é revisada por outro moderador, nunca por quem retirou o post.
-- Decidida, não muda mais.
CREATE FUNCTION "moderation_appeal_guard"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'Contestação já decidida não pode mudar';
  END IF;
  IF NEW."decidedByUserId" IS NOT NULL AND NEW."decidedByUserId" =
     (SELECT "resolvedByUserId" FROM "Report" WHERE "id" = NEW."reportId") THEN
    RAISE EXCEPTION 'A contestação precisa ser revisada por outro moderador';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ModerationAppeal_guard"
  BEFORE INSERT OR UPDATE ON "ModerationAppeal"
  FOR EACH ROW EXECUTE FUNCTION "moderation_appeal_guard"();

CREATE FUNCTION "moderation_appeal_no_delete"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Contestações não são apagadas';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ModerationAppeal_no_delete"
  BEFORE DELETE ON "ModerationAppeal"
  FOR EACH ROW EXECUTE FUNCTION "moderation_appeal_no_delete"();
