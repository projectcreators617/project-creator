import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Carrega o .env da raiz do monorepo (sem dependência extra; recurso nativo do Node).
if (existsSync("../../.env")) process.loadEnvFile("../../.env");

const url = process.env["DATABASE_URL"];

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  // Sem URL, comandos que não tocam no banco (generate, validate) continuam funcionando.
  ...(url ? { datasource: { url } } : {}),
});
