/**
 * Ambiente isolado dos testes E2E: API, worker e site sobem em portas próprias, sobre o
 * banco de TESTE, com um CSRF_SECRET novo a cada execução. Assim os bloqueios gravados no
 * banco por execuções anteriores nunca interferem (a chave dos bloqueios é um HMAC desse
 * segredo) e o rate limit em memória começa zerado. E-mails vão para o Mailpit local.
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT_ENV = fileURLToPath(new URL("../../../../.env", import.meta.url));
if (existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);

export const E2E = {
  webPort: 3200,
  apiPort: 4200,
  get webUrl() {
    return `http://localhost:${this.webPort}`;
  },
  get apiUrl() {
    return `http://127.0.0.1:${this.apiPort}`;
  },
  mailpitUrl: `http://localhost:${process.env["MAILPIT_UI_PORT"] ?? "8025"}`,
};

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} não definida: rode \`pnpm setup:env\` (veja .env.example).`);
  return value;
}

// Uma vez por execução: os processos filhos herdam o mesmo valor pelo ambiente.
process.env["E2E_CSRF_SECRET"] ??= randomBytes(32).toString("base64url");
process.env["E2E_PAYMENTS_WEBHOOK_SECRET"] ??= randomBytes(32).toString("base64url");
// Segredo entre o site e a API (ADR 0036) ligado nos E2E: toda a suíte passa por ele.
process.env["E2E_SITE_API_SECRET"] ??= randomBytes(32).toString("base64url");

/** Variáveis da API e do worker nos testes E2E (sobrepõem as do .env). */
export function backendEnv(): Record<string, string> {
  return {
    APP_ENV: "test",
    NODE_ENV: "test",
    PAYMENTS_MODE: "sandbox",
    DATABASE_URL: required("DATABASE_URL_TEST"),
    API_HOST: "127.0.0.1",
    API_PORT: String(E2E.apiPort),
    CORS_ORIGINS: E2E.webUrl,
    APP_WEB_URL: E2E.webUrl,
    TRUST_PROXY: "false",
    COOKIE_SECURE: "false",
    CSRF_SECRET: required("E2E_CSRF_SECRET"),
    PAYMENTS_SANDBOX_WEBHOOK_SECRET: required("E2E_PAYMENTS_WEBHOOK_SECRET"),
    SITE_API_SECRET: required("E2E_SITE_API_SECRET"),
    EMAIL_PROVIDER: "smtp",
    LOG_LEVEL: "warn",
    // Todos os cadastros dos testes vêm do mesmo IP; o padrão (10 por hora) não basta.
    RATE_LIMIT_REGISTER_PER_HOUR: "500",
    // Toda a suíte passa pelo mesmo IP (o site), em paralelo: o padrão de 300 por minuto não basta.
    RATE_LIMIT_GLOBAL_PER_MINUTE: "5000",
    // Toda a suíte faz login do mesmo IP, em paralelo.
    RATE_LIMIT_LOGIN_PER_MINUTE: "200",
  };
}

/** Variáveis do site nos testes E2E. */
export function webEnv(): Record<string, string> {
  return {
    APP_ENV: "test",
    // O .env local define NODE_ENV=development; o build do site é sempre de produção.
    NODE_ENV: "production",
    PAYMENTS_MODE: "sandbox",
    API_INTERNAL_URL: E2E.apiUrl,
    APP_WEB_URL: E2E.webUrl,
    SITE_API_SECRET: required("E2E_SITE_API_SECRET"),
  };
}
