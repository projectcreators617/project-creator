/**
 * Utilitários de teste de integração. NUNCA importar em código de produção.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Devolve a URL do banco de TESTE e aplica as migrations pendentes nele (`migrate deploy`,
 * não destrutivo). Recusa qualquer banco cujo nome não termine em `_test`, para nunca
 * tocar no banco de desenvolvimento ou de produção por engano.
 */
export function prepareTestDatabase(): string {
  const rootEnv = join(packageRoot, "..", "..", ".env");
  if (!process.env["DATABASE_URL_TEST"] && existsSync(rootEnv)) process.loadEnvFile(rootEnv);

  const url = process.env["DATABASE_URL_TEST"];
  if (!url) throw new Error("DATABASE_URL_TEST não definida (veja .env.example).");
  const dbName = new URL(url).pathname.replace(/^\//, "");
  if (!dbName.endsWith("_test")) {
    throw new Error(`Recusado: o banco de testes deve terminar em "_test" (recebido "${dbName}").`);
  }

  // Executa o CLI do Prisma direto pelo Node (sem shell: nenhum argumento é interpretado).
  const prismaCli = join(packageRoot, "node_modules", "prisma", "build", "index.js");
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy", "--config", "prisma.config.ts"], {
    cwd: packageRoot,
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
  return url;
}

/** E-mail único por teste (isola os testes sem precisar apagar dados). */
export function uniqueEmail(prefix = "teste"): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}@teste.local`;
}

/** Configurações e flags base (idempotente), necessárias para fluxos como o cadastro. */
export { seedBase } from "./seeds/base.js";
