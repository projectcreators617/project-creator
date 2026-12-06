import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./env.js";
import { testEnv } from "../test/config.js";

const base = testEnv();

function issuesOf(env: Record<string, string | undefined>): string[] {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.issues;
    throw error;
  }
  throw new Error("esperava ConfigError");
}

describe("loadConfig", () => {
  it("aplica padrões seguros", () => {
    const config = loadConfig(base);
    expect(config.PAYMENTS_MODE).toBe("sandbox");
    expect(config.API_HOST).toBe("127.0.0.1");
    expect(config.API_PORT).toBe(4000);
    expect(config.TRUST_PROXY).toBe(false);
    expect(config.CORS_ORIGINS).toEqual(["http://localhost:3000"]);
  });

  it("aceita várias origens de CORS separadas por vírgula", () => {
    const config = loadConfig({
      ...base,
      CORS_ORIGINS: "http://localhost:3000, https://app.exemplo.com.br",
    });
    expect(config.CORS_ORIGINS).toEqual(["http://localhost:3000", "https://app.exemplo.com.br"]);
  });

  it("aceita TRUST_PROXY com IPs e CIDRs explícitos", () => {
    const config = loadConfig({ ...base, TRUST_PROXY: "127.0.0.1, ::1,10.0.0.0/8,fd00::/8" });
    expect(config.TRUST_PROXY).toEqual(["127.0.0.1", "::1", "10.0.0.0/8", "fd00::/8"]);
    expect(loadConfig({ ...base, TRUST_PROXY: "false" }).TRUST_PROXY).toBe(false);
  });

  it.each(["true", "1", "2", "localhost", "10.0.0.0/33", "::1/129", "127.0.0.1,lixo"])(
    "recusa TRUST_PROXY=%s (confiar em qualquer cliente permitiria forjar o IP)",
    (value) => {
      expect(issuesOf({ ...base, TRUST_PROXY: value }).join()).toMatch(/^TRUST_PROXY: /);
    },
  );

  it("recusa PAYMENTS_MODE=live", () => {
    expect(issuesOf({ ...base, PAYMENTS_MODE: "live" }).join()).toMatch(
      /^PAYMENTS_MODE: .*não é permitido/,
    );
  });

  it("recusa valores desconhecidos de PAYMENTS_MODE", () => {
    expect(issuesOf({ ...base, PAYMENTS_MODE: "prod" })[0]).toMatch(/^PAYMENTS_MODE:/);
  });

  it("exige APP_ENV, CORS_ORIGINS e DATABASE_URL", () => {
    const issues = issuesOf({});
    expect(issues.some((issue) => issue.startsWith("DATA_ENCRYPTION_KEYS:"))).toBe(true);
    expect(issues.some((issue) => issue.startsWith("EMAIL_FROM:"))).toBe(true);
    expect(issues.some((issue) => issue.startsWith("DATABASE_URL:"))).toBe(true);
    expect(issues.some((issue) => issue.startsWith("APP_ENV:"))).toBe(true);
    expect(issues.some((issue) => issue.startsWith("CORS_ORIGINS:"))).toBe(true);
  });

  it("recusa origem de CORS que não é URL http(s)", () => {
    expect(issuesOf({ ...base, CORS_ORIGINS: "javascript:alert(1)" })[0]).toMatch(/^CORS_ORIGINS/);
    expect(issuesOf({ ...base, CORS_ORIGINS: "*" })[0]).toMatch(/^CORS_ORIGINS/);
  });

  it("recusa DATABASE_URL que não é PostgreSQL", () => {
    expect(issuesOf({ ...base, DATABASE_URL: "mysql://u:p@localhost/db" })[0]).toMatch(
      /^DATABASE_URL:/,
    );
  });

  it("recusa chave de criptografia inválida sem expor o valor", () => {
    const shortKey = Buffer.from("curta").toString("base64");
    const issues = issuesOf({ ...base, DATA_ENCRYPTION_KEYS: `1:${shortKey}` });
    expect(issues[0]).toMatch(/^DATA_ENCRYPTION_KEYS: .*32 bytes/);
    expect(issues.join()).not.toContain(shortKey);
    expect(issuesOf({ ...base, DATA_ENCRYPTION_ACTIVE_KEY_VERSION: "9" })[0]).toMatch(
      /^DATA_ENCRYPTION_KEYS: .*ativa/,
    );
  });

  it("recusa e-mail sandbox em staging e produção", () => {
    expect(issuesOf({ ...base, APP_ENV: "staging", EMAIL_PROVIDER: "sandbox" })[0]).toMatch(
      /^EMAIL_PROVIDER:/,
    );
    expect(
      issuesOf({
        ...base,
        APP_ENV: "production",
        NODE_ENV: "production",
        EMAIL_PROVIDER: "sandbox",
      })[0],
    ).toMatch(/^EMAIL_PROVIDER:/);
  });

  it("exige cookie Secure em staging e produção", () => {
    expect(
      issuesOf({ ...base, APP_ENV: "staging", EMAIL_PROVIDER: "smtp", COOKIE_SECURE: "false" }),
    ).toContainEqual(expect.stringMatching(/^COOKIE_SECURE:/));
  });

  it("recusa armazenamento local em staging e produção (R2 pendente, D63)", () => {
    expect(
      issuesOf({ ...base, APP_ENV: "staging", EMAIL_PROVIDER: "smtp", COOKIE_SECURE: "true" }),
    ).toEqual([expect.stringMatching(/^STORAGE_DRIVER:/)]);
    expect(loadConfig(base).STORAGE_DRIVER).toBe("local");
  });

  it("recusa verificação de identidade simulada em produção (D66)", () => {
    const issues = issuesOf({
      ...base,
      APP_ENV: "production",
      NODE_ENV: "production",
      EMAIL_PROVIDER: "smtp",
      COOKIE_SECURE: "true",
    });
    expect(issues).toContainEqual(expect.stringMatching(/^KYC_PROVIDER:/));
    // Em staging o sandbox continua permitido (ambiente de teste).
    expect(
      issuesOf({ ...base, APP_ENV: "staging", EMAIL_PROVIDER: "smtp", COOKIE_SECURE: "true" }),
    ).not.toContainEqual(expect.stringMatching(/^KYC_PROVIDER:/));
  });

  it("recusa segredo de CSRF curto e inatividade maior que o prazo absoluto", () => {
    expect(issuesOf({ ...base, CSRF_SECRET: "curto" })[0]).toMatch(/^CSRF_SECRET:/);
    expect(
      issuesOf({ ...base, SESSION_ABSOLUTE_TTL_HOURS: "24", SESSION_IDLE_TTL_HOURS: "48" })[0],
    ).toMatch(/^SESSION_IDLE_TTL_HOURS:/);
  });

  it("recusa porta inválida", () => {
    expect(issuesOf({ ...base, API_PORT: "70000" })[0]).toMatch(/^API_PORT:/);
    expect(issuesOf({ ...base, API_PORT: "abc" })[0]).toMatch(/^API_PORT:/);
  });

  it("exige NODE_ENV=production quando APP_ENV=production", () => {
    const issues = issuesOf({
      ...base,
      APP_ENV: "production",
      NODE_ENV: "development",
      EMAIL_PROVIDER: "smtp",
      COOKIE_SECURE: "true",
    });
    expect(issues).toHaveLength(3);
    expect(issues).toContainEqual(expect.stringMatching(/^NODE_ENV:/));
    expect(issues).toContainEqual(expect.stringMatching(/^STORAGE_DRIVER:/));
    expect(issues).toContainEqual(expect.stringMatching(/^KYC_PROVIDER:/));
  });

  it("não expõe o valor recebido na mensagem de erro", () => {
    const secretLike = "s3cr3t-valor-que-nao-pode-vazar";
    const issues = issuesOf({
      ...base,
      LOG_LEVEL: secretLike,
      API_PORT: secretLike,
      DATABASE_URL: `postgresql://u:${secretLike}@`,
    });
    expect(issues.join("\n")).not.toContain(secretLike);
  });
});
