-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "previousTokenHash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Session_previousTokenHash_key" ON "Session"("previousTokenHash");

