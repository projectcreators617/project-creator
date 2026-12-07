/**
 * Endurecimento (PRODUCT_SPEC §13, Fase 5): limite por usuário em todas as rotas e logs sem
 * dados pessoais na URL.
 */
import { afterAll, describe, expect, it } from "vitest";
import { prepareTestDatabase } from "@pc/db/testing";
import { buildApp, type App } from "../app.js";
import {
  authed,
  boss,
  encryptor,
  prisma,
  setupAuthHarness,
  storage,
  uniqueIp,
  verifiedSession,
} from "../test/auth-harness.js";
import { testConfig } from "../test/config.js";
import { safeLogUrl } from "./logger.js";

setupAuthHarness();

let limited: App | undefined;
afterAll(async () => {
  await limited?.close();
});

describe("limite por usuário logado", () => {
  it("conta por pessoa, mesmo trocando de IP, e não afeta outra pessoa", async () => {
    limited = await buildApp(
      testConfig({ DATABASE_URL: prepareTestDatabase(), RATE_LIMIT_USER_PER_MINUTE: "3" }),
      { logger: false, readinessChecks: {}, deps: { prisma, boss, encryptor, storage } },
    );
    const app = limited;
    const first = await verifiedSession();
    const second = await verifiedSession();
    const call = (session: { token: string }) =>
      app.inject({
        method: "GET",
        url: "/v1/me/notifications",
        remoteAddress: uniqueIp(),
        headers: authed(session.token),
      });

    for (let i = 0; i < 3; i += 1) expect((await call(first)).statusCode).toBe(200);
    const blocked = await call(first);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toMatchObject({ code: "rate_limited" });
    expect((await call(second)).statusCode).toBe(200);
  });
});

describe("URL nos logs", () => {
  it("tira a query string e o token do armazenamento local", () => {
    expect(safeLogUrl("/v1/admin/users?q=maria@exemplo.com")).toBe("/v1/admin/users");
    expect(safeLogUrl("/v1/storage/local/abc.def.ghi?x=1")).toBe("/v1/storage/local/[removido]");
    expect(safeLogUrl("/v1/creators/joana")).toBe("/v1/creators/joana");
  });
});
