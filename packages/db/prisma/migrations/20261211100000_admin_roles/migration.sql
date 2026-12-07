-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('SUPPORT', 'MODERATOR', 'FINANCE');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "adminRoles" "AdminRole"[] DEFAULT ARRAY[]::"AdminRole"[];


-- Administradores que já existem mantêm o que faziam antes (candidaturas e denúncias).
UPDATE "User" SET "adminRoles" = ARRAY['MODERATOR']::"AdminRole"[] WHERE "role" = 'ADMIN';

-- Papéis administrativos só existem para ADMIN.
ALTER TABLE "User" ADD CONSTRAINT "User_adminRoles_only_admin"
  CHECK ("role" = 'ADMIN' OR cardinality("adminRoles") = 0);
