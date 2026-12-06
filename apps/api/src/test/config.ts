/** Configuração base para testes. Chave de criptografia gerada por execução (nunca reutilizada). */
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, type Config } from "../config/env.js";

const TEST_KEY = randomBytes(32).toString("base64");
/** Pasta de armazenamento própria de cada execução de teste (nunca a do desenvolvimento). */
export const TEST_STORAGE_DIR = join(tmpdir(), `pc-storage-test-${randomBytes(4).toString("hex")}`);

export function testEnv(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    APP_ENV: "test",
    NODE_ENV: "test",
    CORS_ORIGINS: "http://localhost:3000",
    DATABASE_URL: "postgresql://u:p@localhost:5432/nao_usado_test",
    DATA_ENCRYPTION_KEYS: `1:${TEST_KEY}`,
    DATA_ENCRYPTION_ACTIVE_KEY_VERSION: "1",
    APP_WEB_URL: "http://localhost:3000",
    CSRF_SECRET: "csrf-secret-de-teste-com-mais-de-32-caracteres",
    COOKIE_SECURE: "false",
    EMAIL_PROVIDER: "sandbox",
    EMAIL_FROM: "Teste <teste@exemplo.local>",
    STORAGE_LOCAL_DIR: TEST_STORAGE_DIR,
    PAYMENTS_SANDBOX_WEBHOOK_SECRET: "segredo-de-teste-dos-webhooks-do-simulador",
    ...overrides,
  };
}

export function testConfig(overrides: Record<string, string> = {}): Config {
  return loadConfig(testEnv(overrides));
}
