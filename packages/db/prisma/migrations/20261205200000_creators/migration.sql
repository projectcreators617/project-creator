
-- CreateEnum
CREATE TYPE "CreatorStatus" AS ENUM ('ONBOARDING', 'ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "CreatorApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "KycStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterEnum
ALTER TYPE "ConsentKind" ADD VALUE 'CONTENT_POLICY';

-- CreateTable
CREATE TABLE "CreatorProfile" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "handle" TEXT NOT NULL,
    "publicName" TEXT NOT NULL,
    "bio" TEXT,
    "links" JSONB NOT NULL DEFAULT '[]',
    "showSubscriberCount" BOOLEAN NOT NULL DEFAULT false,
    "status" "CreatorStatus" NOT NULL DEFAULT 'ONBOARDING',
    "kycApprovedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CreatorProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Category" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreatorCategory" (
    "creatorId" UUID NOT NULL,
    "categoryId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CreatorCategory_pkey" PRIMARY KEY ("creatorId","categoryId")
);

-- CreateTable
CREATE TABLE "CreatorApplication" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "desiredHandle" TEXT NOT NULL,
    "pitch" TEXT NOT NULL,
    "links" JSONB NOT NULL DEFAULT '[]',
    "categorySlugs" TEXT[],
    "status" "CreatorApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" UUID,
    "reviewedAt" TIMESTAMPTZ(3),
    "decisionReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CreatorApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreatorInvite" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    "usedById" UUID,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CreatorInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KycVerification" (
    "id" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "providerReference" TEXT NOT NULL,
    "status" "KycStatus" NOT NULL DEFAULT 'PENDING',
    "rejectionReason" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "KycVerification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CreatorProfile_userId_key" ON "CreatorProfile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CreatorProfile_handle_key" ON "CreatorProfile"("handle");

-- CreateIndex
CREATE INDEX "CreatorProfile_status_idx" ON "CreatorProfile"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Category_slug_key" ON "Category"("slug");

-- CreateIndex
CREATE INDEX "CreatorCategory_categoryId_idx" ON "CreatorCategory"("categoryId");

-- CreateIndex
CREATE INDEX "CreatorApplication_status_createdAt_idx" ON "CreatorApplication"("status", "createdAt");

-- CreateIndex
CREATE INDEX "CreatorApplication_userId_idx" ON "CreatorApplication"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CreatorInvite_tokenHash_key" ON "CreatorInvite"("tokenHash");

-- CreateIndex
CREATE INDEX "CreatorInvite_email_idx" ON "CreatorInvite"("email");

-- CreateIndex
CREATE INDEX "CreatorInvite_expiresAt_idx" ON "CreatorInvite"("expiresAt");

-- CreateIndex
CREATE INDEX "KycVerification_creatorId_createdAt_idx" ON "KycVerification"("creatorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "KycVerification_provider_providerReference_key" ON "KycVerification"("provider", "providerReference");

-- AddForeignKey
ALTER TABLE "CreatorProfile" ADD CONSTRAINT "CreatorProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreatorCategory" ADD CONSTRAINT "CreatorCategory_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreatorCategory" ADD CONSTRAINT "CreatorCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreatorApplication" ADD CONSTRAINT "CreatorApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreatorApplication" ADD CONSTRAINT "CreatorApplication_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreatorInvite" ADD CONSTRAINT "CreatorInvite_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreatorInvite" ADD CONSTRAINT "CreatorInvite_usedById_fkey" FOREIGN KEY ("usedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KycVerification" ADD CONSTRAINT "KycVerification_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Regras de negócio no banco (§16.2), revisadas à mão.
-- ---------------------------------------------------------------------------
ALTER TABLE "CreatorProfile" ADD CONSTRAINT "CreatorProfile_handle_chk"
  CHECK ("handle" ~ '^[a-z0-9_]{3,30}$');
ALTER TABLE "CreatorProfile" ADD CONSTRAINT "CreatorProfile_publicName_chk"
  CHECK (char_length(btrim("publicName")) BETWEEN 1 AND 80);
ALTER TABLE "CreatorProfile" ADD CONSTRAINT "CreatorProfile_bio_chk"
  CHECK ("bio" IS NULL OR char_length("bio") <= 1000);
ALTER TABLE "CreatorProfile" ADD CONSTRAINT "CreatorProfile_links_chk"
  CHECK (jsonb_typeof("links") = 'array');

ALTER TABLE "Category" ADD CONSTRAINT "Category_slug_chk" CHECK ("slug" ~ '^[a-z0-9-]{2,40}$');
ALTER TABLE "Category" ADD CONSTRAINT "Category_name_chk"
  CHECK (char_length(btrim("name")) BETWEEN 1 AND 60);

ALTER TABLE "CreatorApplication" ALTER COLUMN "categorySlugs" SET NOT NULL;
ALTER TABLE "CreatorApplication" ALTER COLUMN "categorySlugs" SET DEFAULT '{}';
ALTER TABLE "CreatorApplication" ADD CONSTRAINT "CreatorApplication_desiredHandle_chk"
  CHECK ("desiredHandle" ~ '^[a-z0-9_]{3,30}$');
ALTER TABLE "CreatorApplication" ADD CONSTRAINT "CreatorApplication_pitch_chk"
  CHECK (char_length(btrim("pitch")) BETWEEN 1 AND 2000);
ALTER TABLE "CreatorApplication" ADD CONSTRAINT "CreatorApplication_links_chk"
  CHECK (jsonb_typeof("links") = 'array');
-- Decisão registrada: aprovada ou recusada exige quem e quando.
ALTER TABLE "CreatorApplication" ADD CONSTRAINT "CreatorApplication_review_chk"
  CHECK ("status" NOT IN ('APPROVED', 'REJECTED') OR ("reviewedById" IS NOT NULL AND "reviewedAt" IS NOT NULL));
-- No máximo uma candidatura em análise por pessoa.
CREATE UNIQUE INDEX "CreatorApplication_one_pending_per_user"
  ON "CreatorApplication"("userId") WHERE "status" = 'PENDING';

ALTER TABLE "CreatorInvite" ADD CONSTRAINT "CreatorInvite_email_chk"
  CHECK ("email" = lower(btrim("email")) AND char_length("email") BETWEEN 3 AND 254);
ALTER TABLE "CreatorInvite" ADD CONSTRAINT "CreatorInvite_used_chk"
  CHECK (("usedAt" IS NULL) = ("usedById" IS NULL));

ALTER TABLE "KycVerification" ADD CONSTRAINT "KycVerification_decided_chk"
  CHECK (("status" = 'PENDING') = ("decidedAt" IS NULL));
