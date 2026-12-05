import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { buildApp, type App } from "./app.js";
import type { ReadinessCheck } from "./modules/health/health.routes.js";
import { testConfig } from "./test/config.js";
import { NotFoundError } from "./shared/errors.js";

const ORIGIN = "http://localhost:3000";

const testRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    "/echo",
    { schema: { body: z.object({ name: z.string().min(2), age: z.number().int() }) } },
    async (request) => ({ name: request.body.name }),
  );
  app.get("/missing", async () => {
    throw new NotFoundError("Criador não encontrado.");
  });
  app.get("/ip", async (request) => ({ ip: request.ip }));
  app.get("/boom", async () => {
    throw new Error("detalhe interno: senha=123 em /srv/app.ts:42");
  });
};

let app: App | undefined;

async function makeApp(
  env: Record<string, string> = {},
  readinessChecks: Record<string, ReadinessCheck> = { database: async () => {} },
) {
  const config = testConfig({ CORS_ORIGINS: ORIGIN, ...env });
  app = await buildApp(config, {
    logger: false,
    readinessChecks,
    registerV1: async (v1) => {
      await v1.register(testRoutes);
    },
  });
  return app;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("GET /health", () => {
  it("responde ok com requestId", async () => {
    const res = await (await makeApp()).inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("reaproveita um x-request-id recebido em formato seguro", async () => {
    const res = await (
      await makeApp()
    ).inject({
      method: "GET",
      url: "/health",
      headers: { "x-request-id": "front-abc12345" },
    });
    expect(res.headers["x-request-id"]).toBe("front-abc12345");
  });

  it("descarta x-request-id em formato inseguro", async () => {
    const res = await (
      await makeApp()
    ).inject({
      method: "GET",
      url: "/health",
      headers: { "x-request-id": "abc\ninjetado" },
    });
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("GET /ready", () => {
  it("200 quando todas as checagens passam", async () => {
    const res = await (
      await makeApp({}, { database: async () => {}, queue: async () => {} })
    ).inject({
      method: "GET",
      url: "/ready",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ready", checks: { database: "ok", queue: "ok" } });
  });

  it("503 quando uma checagem falha, sem expor o motivo", async () => {
    const res = await (
      await makeApp(
        {},
        {
          database: async () => {
            throw new Error("senha incorreta para o usuário pc");
          },
        },
      )
    ).inject({ method: "GET", url: "/ready" });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: "not_ready", checks: { database: "fail" } });
    expect(res.body).not.toContain("senha");
  });

  it("503 quando uma checagem não responde a tempo", async () => {
    const hanging: ReadinessCheck = () => new Promise(() => {});
    const a = await makeApp({}, { database: hanging });
    const started = Date.now();
    const res = await a.inject({ method: "GET", url: "/ready" });
    expect(res.statusCode).toBe(503);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe("cabeçalhos de segurança", () => {
  it("envia CSP fechada, nosniff, frame-ancestors, HSTS, Referrer e Permissions-Policy", async () => {
    const res = await (await makeApp()).inject({ method: "GET", url: "/health" });
    expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["strict-transport-security"]).toContain("max-age=31536000");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["permissions-policy"]).toContain("camera=()");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("CORS", () => {
  it("libera a origem configurada com credenciais", async () => {
    const res = await (
      await makeApp()
    ).inject({
      method: "OPTIONS",
      url: "/v1/echo",
      headers: { origin: ORIGIN, "access-control-request-method": "POST" },
    });
    expect(res.headers["access-control-allow-origin"]).toBe(ORIGIN);
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("não libera origem desconhecida", async () => {
    const res = await (
      await makeApp()
    ).inject({
      method: "OPTIONS",
      url: "/v1/echo",
      headers: {
        origin: "https://site-malicioso.example",
        "access-control-request-method": "POST",
      },
    });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("erros no formato RFC 9457", () => {
  it("404 em rota inexistente", async () => {
    const res = await (await makeApp()).inject({ method: "GET", url: "/v1/nao-existe?x=1" });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    const body = res.json();
    expect(body).toMatchObject({
      type: "urn:problem:not_found",
      status: 404,
      code: "not_found",
      instance: "/v1/nao-existe",
    });
    expect(body.requestId).toBe(res.headers["x-request-id"]);
  });

  it("erro de domínio mantém código e detalhe", async () => {
    const res = await (await makeApp()).inject({ method: "GET", url: "/v1/missing" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: "not_found", detail: "Criador não encontrado." });
  });

  it("400 com lista de campos inválidos", async () => {
    const res = await (
      await makeApp()
    ).inject({
      method: "POST",
      url: "/v1/echo",
      payload: { name: "a", age: "x" },
    });
    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.code).toBe("validation_failed");
    const fields = body.errors.map((e: { field: string }) => e.field).sort();
    expect(fields).toEqual(["body.age", "body.name"]);
  });

  it("400 para JSON malformado", async () => {
    const res = await (
      await makeApp()
    ).inject({
      method: "POST",
      url: "/v1/echo",
      headers: { "content-type": "application/json" },
      payload: "{malformado",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("bad_request");
  });

  it("415 para content-type não suportado", async () => {
    const res = await (
      await makeApp()
    ).inject({
      method: "POST",
      url: "/v1/echo",
      headers: { "content-type": "application/xml" },
      payload: "<a/>",
    });
    expect(res.statusCode).toBe(415);
    expect(res.json().code).toBe("unsupported_media_type");
  });

  it("500 genérico sem vazar mensagem nem stack", async () => {
    const res = await (await makeApp()).inject({ method: "GET", url: "/v1/boom" });
    expect(res.statusCode).toBe(500);
    expect(res.json().code).toBe("internal_error");
    expect(res.body).not.toContain("senha");
    expect(res.body).not.toContain("app.ts");
    expect(res.body).not.toContain("stack");
  });
});

describe("rate limit global", () => {
  it("responde 429 em problem+json após o limite", async () => {
    const a = await makeApp({ RATE_LIMIT_GLOBAL_PER_MINUTE: "2" });
    await a.inject({ method: "GET", url: "/v1/missing" });
    await a.inject({ method: "GET", url: "/v1/missing" });
    const res = await a.inject({ method: "GET", url: "/v1/missing" });
    expect(res.statusCode).toBe(429);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.json()).toMatchObject({ code: "rate_limited", status: 429 });
    expect(res.headers["retry-after"]).toBeDefined();
  });

  it("não limita o /health", async () => {
    const a = await makeApp({ RATE_LIMIT_GLOBAL_PER_MINUTE: "1" });
    for (let i = 0; i < 3; i += 1) {
      expect((await a.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    }
  });
});

describe("TRUST_PROXY", () => {
  const forged = { "x-forwarded-for": "203.0.113.9" };

  it("ignora X-Forwarded-For por padrão (cliente não escolhe o próprio IP)", async () => {
    const res = await (
      await makeApp()
    ).inject({ method: "GET", url: "/v1/ip", headers: forged, remoteAddress: "198.51.100.7" });
    expect(res.json()).toEqual({ ip: "198.51.100.7" });
  });

  it("só aceita X-Forwarded-For vindo de um proxy da lista", async () => {
    const trusted = await makeApp({ TRUST_PROXY: "127.0.0.1,::1" });
    const viaProxy = await trusted.inject({
      method: "GET",
      url: "/v1/ip",
      headers: forged,
      remoteAddress: "127.0.0.1",
    });
    expect(viaProxy.json()).toEqual({ ip: "203.0.113.9" });

    const direct = await trusted.inject({
      method: "GET",
      url: "/v1/ip",
      headers: forged,
      remoteAddress: "198.51.100.7",
    });
    expect(direct.json()).toEqual({ ip: "198.51.100.7" });
  });
});
