-- CreateEnum
CREATE TYPE "DataExportStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "DataExport" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "DataExportStatus" NOT NULL DEFAULT 'PENDING',
    "jsonKey" TEXT,
    "textKey" TEXT,
    "completedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DataExport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DataExport_userId_createdAt_idx" ON "DataExport"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "DataExport" ADD CONSTRAINT "DataExport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Pedido pronto tem os dois arquivos e prazo; pendente ou com falha não tem arquivo.
ALTER TABLE "DataExport" ADD CONSTRAINT "DataExport_ready_files_check" CHECK (
  ("status" = 'READY' AND "jsonKey" IS NOT NULL AND "textKey" IS NOT NULL
     AND "completedAt" IS NOT NULL AND "expiresAt" IS NOT NULL)
  OR ("status" <> 'READY' AND "jsonKey" IS NULL AND "textKey" IS NULL)
);
