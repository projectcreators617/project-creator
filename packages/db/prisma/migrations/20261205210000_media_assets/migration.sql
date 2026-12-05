-- CreateEnum
CREATE TYPE "MediaKind" AS ENUM ('IMAGE', 'VIDEO');

-- CreateEnum
CREATE TYPE "MediaPurpose" AS ENUM ('AVATAR', 'COVER', 'POST', 'POST_PREVIEW');

-- CreateEnum
CREATE TYPE "MediaStatus" AS ENUM ('PENDING_UPLOAD', 'PROCESSING', 'READY', 'REJECTED', 'QUARANTINED', 'DELETED');

-- CreateEnum
CREATE TYPE "StorageBucket" AS ENUM ('PUBLIC', 'PRIVATE');

-- AlterTable
ALTER TABLE "CreatorProfile" ADD COLUMN     "avatarId" UUID,
ADD COLUMN     "coverId" UUID;

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "kind" "MediaKind" NOT NULL,
    "purpose" "MediaPurpose" NOT NULL,
    "status" "MediaStatus" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "mimeType" TEXT NOT NULL,
    "declaredBytes" BIGINT NOT NULL,
    "sizeBytes" BIGINT,
    "width" INTEGER,
    "height" INTEGER,
    "sha256" TEXT,
    "bucket" "StorageBucket" NOT NULL,
    "storageKey" TEXT NOT NULL,
    "variants" JSONB NOT NULL DEFAULT '{}',
    "statusReason" TEXT,
    "processedAt" TIMESTAMPTZ(3),
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_storageKey_key" ON "MediaAsset"("storageKey");

-- CreateIndex
CREATE INDEX "MediaAsset_ownerId_createdAt_idx" ON "MediaAsset"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "MediaAsset_status_createdAt_idx" ON "MediaAsset"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CreatorProfile_avatarId_key" ON "CreatorProfile"("avatarId");

-- CreateIndex
CREATE UNIQUE INDEX "CreatorProfile_coverId_key" ON "CreatorProfile"("coverId");

-- AddForeignKey
ALTER TABLE "CreatorProfile" ADD CONSTRAINT "CreatorProfile_avatarId_fkey" FOREIGN KEY ("avatarId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreatorProfile" ADD CONSTRAINT "CreatorProfile_coverId_fkey" FOREIGN KEY ("coverId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Regras de negócio no banco (§16.2), revisadas à mão.
-- ---------------------------------------------------------------------------
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_declaredBytes_chk" CHECK ("declaredBytes" > 0);
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_sizeBytes_chk"
  CHECK ("sizeBytes" IS NULL OR ("sizeBytes" > 0 AND "sizeBytes" <= "declaredBytes"));
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_dimensions_chk"
  CHECK (("width" IS NULL OR "width" > 0) AND ("height" IS NULL OR "height" > 0));
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_mimeType_chk"
  CHECK ("mimeType" IN ('image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime'));
-- Chave gerada pelo servidor: sem "..", sem barra inicial, só caracteres seguros.
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_storageKey_chk"
  CHECK ("storageKey" ~ '^[a-z0-9][a-z0-9/_-]*(\.[a-z0-9]+)?$' AND "storageKey" NOT LIKE '%..%');
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_variants_chk" CHECK (jsonb_typeof("variants") = 'object');
-- Mídia de post nunca fica no bucket público; avatar, capa e prévia nunca no privado.
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_bucket_chk"
  CHECK (("purpose" = 'POST') = ("bucket" = 'PRIVATE'));
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_ready_chk"
  CHECK ("status" <> 'READY' OR ("sizeBytes" IS NOT NULL AND "sha256" IS NOT NULL AND "processedAt" IS NOT NULL));
-- Avatar, capa e prévia são imagens.
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_kind_chk"
  CHECK ("purpose" IN ('POST') OR "kind" = 'IMAGE');
