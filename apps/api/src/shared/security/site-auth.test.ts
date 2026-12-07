import { afterEach, describe, expect, it } from "vitest";
import { SITE_AUTH_HEADER } from "@pc/contracts";
import { buildApp, type App } from "../../app.js";
import { testConfig } from "../../test/config.js";
import { isSiteAuthExempt, siteSecretMatches } from "./site-auth.js";

const SECRET = "segredo-do-site-com-mais-de-32-caracteres";

let app: App | undefined;

async function makeApp(env: Record<string, string> = {}) {
  app = await buildApp(testConfig({ SITE_API_SECRET: SECRET, ...env }), {
    logger: false,
    readinessChecks: { database: async () => {} },
    registerV1: async (v1) => {
      v1.get("/ip", async (request) => ({ ip: request.ip }));
      v1.post("/webhooks/teste", async () => ({ recebido: true }));
    },
  });
  return app;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("segredo entre o site e a API (ADR 0036)", () => {
  it("compara o segredo e reconhece as rotas de fora", () => {
    expect(siteSecretMatches(SECRET, SECRET)).toBe(true);
    expect(siteSecretMatches(SECRET, `${SECRET}x`)).toBe(false);
    expect(siteSecretMatches(SECRET, "")).toBe(false);
    expect(siteSecretMatches(SECRET, undefined)).toBe(false);
    expect(siteSecretMatches(SECRET, [SECRET])).toBe(false);
    expect(isSiteAuthExempt("/health")).toBe(true);
    expect(isSiteAuthExempt("/ready?x=1")).toBe(true);
    expect(isSiteAuthExempt("/v1/webhooks/payments/sandbox")).toBe(true);
    expect(isSiteAuthExempt("/v1/me")).toBe(false);
    expect(isSiteAuthExempt("/healthz")).toBe(false);
  });

  it("recusa quem chama sem o segredo ou com o segredo errado", async () => {
    const api = await makeApp();
    const missing = await api.inject({ method: "GET", url: "/v1/ip" });
    expect(missing.statusCode).toBe(403);
    expect(missing.json()).toMatchObject({ code: "forbidden" });
    const wrong = await api.inject({
      method: "GET",
      url: "/v1/ip",
      headers: { [SITE_AUTH_HEADER]: "outro-segredo-qualquer-com-32-caracteres" },
    });
    expect(wrong.statusCode).toBe(403);
  });

  it("monitor e webhooks continuam chegando sem o segredo", async () => {
    const api = await makeApp();
    expect((await api.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    expect((await api.inject({ method: "GET", url: "/ready" })).statusCode).toBe(200);
    const hook = await api.inject({ method: "POST", url: "/v1/webhooks/teste" });
    expect(hook.statusCode).toBe(200);
  });

  it("com o segredo, usa o IP que o site informa, e o limite conta por esse IP", async () => {
    const api = await makeApp({ RATE_LIMIT_GLOBAL_PER_MINUTE: "2" });
    // A hospedagem da API acrescenta o endereço de quem conectou (o site) depois do visitante.
    const call = (visitor: string) =>
      api.inject({
        method: "GET",
        url: "/v1/ip",
        remoteAddress: "10.9.9.9",
        headers: { [SITE_AUTH_HEADER]: SECRET, "x-forwarded-for": `${visitor}, 203.0.113.50` },
      });

    const first = await call("198.51.100.7");
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ ip: "198.51.100.7" });
    expect((await call("198.51.100.7")).statusCode).toBe(200);
    expect((await call("198.51.100.7")).statusCode).toBe(429);
    // Outro visitante, mesmo vindo do mesmo servidor do site, tem o próprio limite.
    expect((await call("198.51.100.8")).statusCode).toBe(200);
  });

  it("sem o segredo configurado, nada muda e o x-forwarded-for é ignorado", async () => {
    const api = await makeApp({ SITE_API_SECRET: "" });
    const res = await api.inject({
      method: "GET",
      url: "/v1/ip",
      remoteAddress: "10.9.9.9",
      headers: { "x-forwarded-for": "198.51.100.7" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ip: "10.9.9.9" });
  });

  it("recusa segredo curto na configuração", () => {
    expect(() => testConfig({ SITE_API_SECRET: "curto" })).toThrow(/SITE_API_SECRET/);
  });
});
