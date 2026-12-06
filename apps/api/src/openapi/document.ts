/**
 * Gera a especificação OpenAPI a partir das rotas reais (schemas Zod), sem abrir porta e
 * sem conectar ao banco: as dependências são criadas, mas nunca usadas.
 */
import { createPrismaClient } from "@pc/db";
import { buildApp } from "../app.js";
import { loadConfig } from "../config/env.js";
import { createQueue } from "../jobs/queue.js";
import { createStorageProvider } from "../providers/storage/index.js";
import { createEncryptor } from "../shared/security/index.js";

/** Configuração fictícia, só para montar as rotas. Nenhum valor é usado para conectar. */
const GENERATION_ENV = {
  APP_ENV: "test",
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://openapi:openapi@127.0.0.1:1/openapi_nao_conecta",
  CORS_ORIGINS: "http://localhost:3000",
  DATA_ENCRYPTION_KEYS: `1:${Buffer.alloc(32).toString("base64")}`,
  DATA_ENCRYPTION_ACTIVE_KEY_VERSION: "1",
  APP_WEB_URL: "http://localhost:3000",
  CSRF_SECRET: "somente-para-gerar-a-documentacao-openapi",
  PAYMENTS_SANDBOX_WEBHOOK_SECRET: "somente-para-gerar-a-documentacao-openapi",
  COOKIE_SECURE: "false",
  EMAIL_PROVIDER: "sandbox",
  EMAIL_FROM: "Documentação <docs@exemplo.local>",
};

export interface OpenApiDocument {
  openapi: string;
  paths: Record<string, Record<string, { responses?: Record<string, unknown> }>>;
  [key: string]: unknown;
}

export async function generateOpenApi(): Promise<OpenApiDocument> {
  const config = loadConfig(GENERATION_ENV);
  const prisma = createPrismaClient(config.DATABASE_URL);
  const boss = createQueue({
    connectionString: config.DATABASE_URL,
    role: "api",
    onError: () => undefined,
  });
  const app = await buildApp(config, {
    logger: false,
    openapi: true,
    readinessChecks: { database: async () => undefined },
    deps: {
      prisma,
      boss,
      encryptor: createEncryptor(config),
      storage: createStorageProvider(config),
    },
  });
  try {
    await app.ready();
    return app.swagger() as unknown as OpenApiDocument;
  } finally {
    await app.close();
    await prisma.$disconnect();
  }
}

/** Tabela em Markdown (pt-BR) com os endpoints, para docs/API.md. */
export function endpointsTable(document: OpenApiDocument): string {
  const rows = Object.entries(document.paths)
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, operation]) => {
        const codes = Object.keys(operation.responses ?? {}).join(", ") || "—";
        return `| \`${method.toUpperCase()}\` | \`${path}\` | ${codes} |`;
      }),
    );
  return ["| Método | Caminho | Respostas documentadas |", "| --- | --- | --- |", ...rows].join(
    "\n",
  );
}
