import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@pc/db";
import { prepareTestDatabase } from "@pc/db/testing";
import { buildApp, type App } from "./app.js";
import { loadConfig } from "./config/env.js";

let prisma: PrismaClient;
let app: App;

beforeAll(async () => {
  const url = prepareTestDatabase();
  prisma = createPrismaClient(url);
  app = await buildApp(
    loadConfig({ APP_ENV: "test", CORS_ORIGINS: "http://localhost:3000", DATABASE_URL: url }),
    {
      logger: false,
      readinessChecks: {
        database: async () => {
          await prisma.$queryRaw`SELECT 1`;
        },
      },
    },
  );
});

afterAll(async () => {
  await app?.close();
  await prisma?.$disconnect();
});

describe("/ready com PostgreSQL real", () => {
  it("responde pronto quando o banco está acessível", async () => {
    const res = await app.inject({ method: "GET", url: "/ready" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ready", checks: { database: "ok" } });
  });

  it("responde 503 quando o banco está inacessível", async () => {
    // Porta onde nada escuta: simula banco fora do ar sem derrubar o PostgreSQL local.
    const offline = createPrismaClient("postgresql://pc:x@127.0.0.1:1/project_creator_test");
    const offlineApp = await buildApp(
      loadConfig({
        APP_ENV: "test",
        CORS_ORIGINS: "http://localhost:3000",
        DATABASE_URL: "postgresql://pc:x@127.0.0.1:1/project_creator_test",
      }),
      {
        logger: false,
        readinessChecks: {
          database: async () => {
            await offline.$queryRaw`SELECT 1`;
          },
        },
      },
    );
    try {
      const res = await offlineApp.inject({ method: "GET", url: "/ready" });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ status: "not_ready", checks: { database: "fail" } });
    } finally {
      await offlineApp.close();
      await offline.$disconnect();
    }
  });
});
