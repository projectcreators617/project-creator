import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";

export interface CreatePrismaClientOptions {
  /** Máximo de conexões no pool (padrão do driver se omitido). */
  maxConnections?: number;
}

/**
 * Cria o cliente Prisma com o driver `pg` (Prisma 7 usa driver adapters).
 * A URL vem sempre da configuração validada de quem chama, nunca de leitura direta do ambiente aqui.
 */
export function createPrismaClient(
  databaseUrl: string,
  options: CreatePrismaClientOptions = {},
): PrismaClient {
  const adapter = new PrismaPg({
    connectionString: databaseUrl,
    ...(options.maxConnections === undefined ? {} : { max: options.maxConnections }),
  });
  return new PrismaClient({ adapter });
}
