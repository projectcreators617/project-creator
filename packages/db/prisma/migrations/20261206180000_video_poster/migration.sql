-- Capa de vídeo escolhida pelo criador (D64).

-- AlterTable
ALTER TABLE "PostMedia" ADD COLUMN     "posterId" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "PostMedia_posterId_key" ON "PostMedia"("posterId");

-- AddForeignKey
ALTER TABLE "PostMedia" ADD CONSTRAINT "PostMedia_posterId_fkey" FOREIGN KEY ("posterId") REFERENCES "MediaAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CHECKs escritos à mão ------------------------------------------------------------------

-- O arquivo não pode ser capa de si mesmo.
ALTER TABLE "PostMedia" ADD CONSTRAINT "PostMedia_poster_not_self_check"
  CHECK ("posterId" IS NULL OR "posterId" <> "mediaId");
