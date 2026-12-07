import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PgBoss } from "pg-boss";
import { createPrismaClient, type PrismaClient } from "@pc/db";
import { prepareTestDatabase, uniqueEmail } from "@pc/db/testing";
import { SandboxEmailProvider } from "../providers/email/index.js";
import { createEncryptor } from "../shared/security/index.js";
import { testConfig } from "../test/config.js";
import { enqueueEmail, processEmailJob, type EmailJobData } from "./email.job.js";
import { createQueue, ensureQueues, QUEUE } from "./queue.js";

let prisma: PrismaClient;
let boss: PgBoss;
const encryptor = createEncryptor(testConfig());

beforeAll(async () => {
  const url = prepareTestDatabase();
  prisma = createPrismaClient(url);
  boss = createQueue({
    connectionString: url,
    role: "worker",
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

async function jobExists(id: string): Promise<boolean> {
  return (await boss.findJobs(QUEUE.emailSend, { id })).length > 0;
}

describe("fila de e-mail", () => {
  it("ensureQueues é idempotente e configura retry e dead-letter", async () => {
    await ensureQueues(boss);
    const queue = await boss.getQueue(QUEUE.emailSend);
    expect(queue).toMatchObject({
      retryLimit: 6,
      retryBackoff: true,
      deadLetter: QUEUE.deadLetter,
    });
    expect(await boss.getQueue(QUEUE.deadLetter)).not.toBeNull();
  });

  it("toda fila declarada existe (o worker agenda e escuta sem cair)", async () => {
    await ensureQueues(boss);
    for (const name of Object.values(QUEUE)) {
      expect(await boss.getQueue(name), name).not.toBeNull();
    }
  });

  it("job criado em transação confirmada existe (outbox)", async () => {
    const to = uniqueEmail();
    const id = await prisma.$transaction(async (tx) => {
      await tx.auditLog.create({ data: { actorType: "SYSTEM", action: "test.outbox.commit" } });
      return enqueueEmail({ boss, encryptor }, { to, subject: "Oi", text: "ok" }, { tx });
    });
    expect(await jobExists(id)).toBe(true);
  });

  it("job criado em transação desfeita NÃO existe (outbox)", async () => {
    let jobId = "";
    await expect(
      prisma.$transaction(async (tx) => {
        jobId = await enqueueEmail(
          { boss, encryptor },
          { to: uniqueEmail(), subject: "Oi", text: "ok" },
          { tx },
        );
        throw new Error("falha depois de enfileirar");
      }),
    ).rejects.toThrow(/falha depois/);
    expect(jobId).not.toBe("");
    expect(await jobExists(jobId)).toBe(false);
  });

  it("conteúdo do job fica cifrado no banco", async () => {
    const to = uniqueEmail("destinatario");
    const id = await enqueueEmail(
      { boss, encryptor },
      { to, subject: "Assunto secreto", text: "https://site/verificar?token=abc123" },
    );
    const [row] = await prisma.$queryRaw<{ data: unknown }[]>`
      SELECT data FROM pgboss.job WHERE id = ${id}::uuid`;
    const stored = JSON.stringify(row?.data);
    expect(stored).not.toContain(to);
    expect(stored).not.toContain("token=abc123");
    expect(stored).not.toContain("secreto");
  });

  it("worker processa o job ponta a ponta", async () => {
    const provider = new SandboxEmailProvider();
    const to = uniqueEmail("ponta");
    await boss.work<EmailJobData>(
      QUEUE.emailSend,
      { batchSize: 1, pollingIntervalSeconds: 0.5 },
      async ([job]) => {
        if (job) await processEmailJob({ provider, encryptor }, job.data);
      },
    );
    try {
      await enqueueEmail({ boss, encryptor }, { to, subject: "Ponta a ponta", text: "ok" });
      const deadline = Date.now() + 15_000;
      while (!provider.sent.some((m) => m.to === to) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      expect(provider.sent.find((m) => m.to === to)?.subject).toBe("Ponta a ponta");
    } finally {
      await boss.offWork(QUEUE.emailSend);
    }
  });
});
