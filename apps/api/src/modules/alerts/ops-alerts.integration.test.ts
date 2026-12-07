import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PgBoss } from "pg-boss";
import { createPrismaClient, type PrismaClient } from "@pc/db";
import { prepareTestDatabase, seedBase } from "@pc/db/testing";
import { createQueue, ensureQueues, QUEUE } from "../../jobs/queue.js";
import { createEncryptor } from "../../shared/security/index.js";
import { testConfig } from "../../test/config.js";
import { runOpsAlerts } from "./ops-alerts.service.js";

let prisma: PrismaClient;
let boss: PgBoss;
const config = testConfig();
const encryptor = createEncryptor(config);

beforeAll(async () => {
  const url = prepareTestDatabase();
  prisma = createPrismaClient(url);
  await seedBase(prisma);
  boss = createQueue({
    connectionString: url,
    role: "api",
    onError: (error) => {
      throw error;
    },
  });
  await boss.start();
  await ensureQueues(boss);
});

afterAll(async () => {
  await boss?.stop({ graceful: false });
  await prisma?.$disconnect();
});

async function emailJobs(): Promise<number> {
  return (await boss.findJobs(QUEUE.emailSend, { limit: 100_000 })).length;
}

describe("alertas operacionais (§18)", () => {
  it("avisos recusados acima do limite disparam um alerta por janela, com e-mail", async () => {
    // Um instante só deste teste: as janelas anteriores (de outras execuções) não interferem.
    const now = new Date(Date.UTC(2090, 0, 1) + Math.floor(Math.random() * 1e6) * 3_600_000);
    await prisma.webhookEvent.createMany({
      data: Array.from({ length: 5 }, () => ({
        provider: "sandbox",
        status: "REJECTED" as const,
        payload: { reason: "assinatura inválida" },
        receivedAt: new Date(now.getTime() - 60_000),
      })),
    });
    const deps = {
      prisma,
      boss,
      encryptor,
      config: { ...config, ALERT_EMAILS: ["operacao@exemplo.test", "fundador@exemplo.test"] },
    };

    const before = await emailJobs();
    // Avisos RECEIVED de outros testes também podem disparar "parados": o teste olha só o seu.
    const sent = await runOpsAlerts(deps, now);
    expect(sent).toContain("webhook_rejected");
    expect(await emailJobs()).toBe(before + 2 * sent.length);

    // Mesma janela: não repete.
    expect(await runOpsAlerts(deps, new Date(now.getTime() + 60_000))).toEqual([]);
    expect(await emailJobs()).toBe(before + 2 * sent.length);

    const alert = await prisma.opsAlert.findFirstOrThrow({
      where: {
        dedupeKey: { startsWith: "webhook_rejected:" },
        createdAt: { gte: new Date(Date.now() - 60_000) },
      },
      orderBy: { createdAt: "desc" },
    });
    expect(alert.details).toEqual({ count: 5, threshold: 5 });
    // Registro: não muda nem some.
    await expect(
      prisma.opsAlert.update({ where: { id: alert.id }, data: { summary: "x" } }),
    ).rejects.toThrow();
    await expect(prisma.opsAlert.delete({ where: { id: alert.id } })).rejects.toThrow();
  });

  it("abaixo do limite não alerta", async () => {
    const now = new Date(Date.UTC(2095, 0, 1) + Math.floor(Math.random() * 1e6) * 3_600_000);
    await prisma.webhookEvent.create({
      data: {
        provider: "sandbox",
        status: "REJECTED",
        payload: { reason: "assinatura inválida" },
        receivedAt: new Date(now.getTime() - 60_000),
      },
    });
    const deps = { prisma, boss, encryptor, config: { ...config, ALERT_EMAILS: [] } };
    expect(await runOpsAlerts(deps, now)).not.toContain("webhook_rejected");
  });
});
