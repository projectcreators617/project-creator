-- CreateEnum
CREATE TYPE "PostPeople" AS ENUM ('NO_OTHERS', 'WITH_PARTICIPANTS');

-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "people" "PostPeople" NOT NULL DEFAULT 'NO_OTHERS';

-- CreateTable
CREATE TABLE "PostParticipant" (
    "postId" UUID NOT NULL,
    "consentId" UUID NOT NULL,

    CONSTRAINT "PostParticipant_pkey" PRIMARY KEY ("postId","consentId")
);

-- CreateIndex
CREATE INDEX "PostParticipant_consentId_idx" ON "PostParticipant"("consentId");

-- AddForeignKey
ALTER TABLE "PostParticipant" ADD CONSTRAINT "PostParticipant_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostParticipant" ADD CONSTRAINT "PostParticipant_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "ParticipantConsent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Autorização é prova (§15.1): nunca é apagada, e só muda para registrar a revogação, uma vez.
CREATE FUNCTION public.pc_participant_consent_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Autorização de participante não pode ser apagada.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."creatorId" <> OLD."creatorId"
    OR NEW."participantName" <> OLD."participantName"
    OR NEW."adultDeclaredAt" <> OLD."adultDeclaredAt"
    OR NEW."documentReference" IS DISTINCT FROM OLD."documentReference"
    OR NEW."createdAt" <> OLD."createdAt"
    OR (OLD."revokedAt" IS NOT NULL AND NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt") THEN
    RAISE EXCEPTION 'Autorização de participante só muda para ser revogada.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER participant_consent_guard BEFORE UPDATE OR DELETE ON "ParticipantConsent"
  FOR EACH ROW EXECUTE FUNCTION public.pc_participant_consent_guard();

-- Post só liga autorizações ativas do próprio criador.
CREATE FUNCTION public.pc_post_participant_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "Post" p JOIN "ParticipantConsent" c ON c."creatorId" = p."creatorId"
    WHERE p."id" = NEW."postId" AND c."id" = NEW."consentId" AND c."revokedAt" IS NULL
  ) THEN
    RAISE EXCEPTION 'A autorização não é do criador do post ou foi revogada.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER post_participant_guard BEFORE INSERT OR UPDATE ON "PostParticipant"
  FOR EACH ROW EXECUTE FUNCTION public.pc_post_participant_guard();
