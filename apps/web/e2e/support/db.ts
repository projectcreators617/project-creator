/**
 * Acesso direto ao banco de TESTE nos E2E, só para preparar o que a interface ainda não
 * permite fazer (ex.: promover uma conta a administrador, que não tem tela de propósito).
 */
import { createPrismaClient, type PrismaClient } from "@pc/db";
import { backendEnv } from "./env";

let client: PrismaClient | null = null;

export function testDb(): PrismaClient {
  const url = backendEnv()["DATABASE_URL"] ?? "";
  if (!new URL(url).pathname.endsWith("_test")) {
    throw new Error("Recusado: os E2E só mexem no banco de teste (nome terminado em _test).");
  }
  client ??= createPrismaClient(url);
  return client;
}

export async function promoteToAdmin(email: string): Promise<void> {
  await testDb().user.update({ where: { email }, data: { role: "ADMIN" } });
}

/** Torna a conta criadora direto no banco (a aprovação pela tela já tem o próprio teste). */
export async function makeCreator(email: string, handle: string): Promise<void> {
  const db = testDb();
  const user = await db.user.update({ where: { email }, data: { role: "CREATOR" } });
  await db.creatorProfile.create({
    data: { userId: user.id, handle, publicName: "Criadora E2E" },
  });
}
