import type { Prisma, PrismaClient } from "@pc/db";

/** Cliente do Prisma ou transação em andamento: repositórios aceitam os dois. */
export type Db = PrismaClient | Prisma.TransactionClient;

/** Metadados da requisição usados em auditoria e sessões. */
export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
}
