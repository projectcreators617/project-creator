-- CreateEnum
CREATE TYPE "PostStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED', 'REMOVED_BY_MODERATION');

-- CreateEnum
CREATE TYPE "PostVisibility" AS ENUM ('PUBLIC', 'ALL_SUBSCRIBERS');

-- CreateEnum
CREATE TYPE "PostRating" AS ENUM ('GENERAL', 'SENSITIVE');

-- CreateTable
CREATE TABLE "Post" (
    "id" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "status" "PostStatus" NOT NULL DEFAULT 'DRAFT',
    "visibility" "PostVisibility" NOT NULL DEFAULT 'PUBLIC',
    "rating" "PostRating" NOT NULL DEFAULT 'GENERAL',
    "title" TEXT,
    "bodySource" TEXT NOT NULL DEFAULT '',
    "bodyHtml" TEXT NOT NULL DEFAULT '',
    "previewTitle" TEXT,
    "previewText" TEXT,
    "previewImageId" UUID,
    "scheduledAt" TIMESTAMPTZ(3),
    "publishedAt" TIMESTAMPTZ(3),
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Post_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PostMedia" (
    "postId" UUID NOT NULL,
    "mediaId" UUID NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "PostMedia_pkey" PRIMARY KEY ("postId","mediaId")
);

-- CreateTable
CREATE TABLE "ParticipantConsent" (
    "id" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "participantName" TEXT NOT NULL,
    "adultDeclaredAt" TIMESTAMPTZ(3) NOT NULL,
    "documentReference" TEXT,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ParticipantConsent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Post_previewImageId_key" ON "Post"("previewImageId");

-- CreateIndex
CREATE INDEX "Post_creatorId_status_publishedAt_idx" ON "Post"("creatorId", "status", "publishedAt");

-- CreateIndex
CREATE INDEX "Post_status_scheduledAt_idx" ON "Post"("status", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "PostMedia_mediaId_key" ON "PostMedia"("mediaId");

-- CreateIndex
CREATE UNIQUE INDEX "PostMedia_postId_position_key" ON "PostMedia"("postId", "position");

-- CreateIndex
CREATE INDEX "ParticipantConsent_creatorId_idx" ON "ParticipantConsent"("creatorId");

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Post" ADD CONSTRAINT "Post_previewImageId_fkey" FOREIGN KEY ("previewImageId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostMedia" ADD CONSTRAINT "PostMedia_postId_fkey" FOREIGN KEY ("postId") REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostMedia" ADD CONSTRAINT "PostMedia_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParticipantConsent" ADD CONSTRAINT "ParticipantConsent_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Regras que o banco garante mesmo se a API falhar.
ALTER TABLE "Post" ADD CONSTRAINT "Post_text_lengths_chk" CHECK (
  (title IS NULL OR char_length(title) BETWEEN 1 AND 120)
  AND (char_length("bodySource") <= 20000)
  AND ("previewTitle" IS NULL OR char_length("previewTitle") BETWEEN 1 AND 120)
  AND ("previewText" IS NULL OR char_length("previewText") BETWEEN 1 AND 280)
);
-- Agendado sempre tem data; publicado ou arquivado sempre tem data de publicação.
ALTER TABLE "Post" ADD CONSTRAINT "Post_scheduled_chk"
  CHECK (status <> 'SCHEDULED' OR "scheduledAt" IS NOT NULL);
ALTER TABLE "Post" ADD CONSTRAINT "Post_published_chk"
  CHECK (status NOT IN ('PUBLISHED', 'ARCHIVED') OR "publishedAt" IS NOT NULL);
ALTER TABLE "PostMedia" ADD CONSTRAINT "PostMedia_position_chk" CHECK (position >= 0);

-- Versão vigente da Política de Conteúdo (§15.3), junto das demais versões legais.
UPDATE "PlatformSetting"
SET value = value || '{"contentPolicy": "0-rascunho"}'::jsonb
WHERE key = 'legal.document_versions' AND NOT (value ? 'contentPolicy');
