import { createPrismaClient } from "@pc/db";
import { buildApp } from "./app.js";
import { ConfigError, loadConfig } from "./config/env.js";
import { createQueue, ensureQueues, QUEUE } from "./jobs/queue.js";
import { createStorageProvider } from "./providers/storage/index.js";
import { createEncryptor } from "./shared/security/index.js";

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      // Logger ainda não existe: a configuração é que define o nível de log.
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }

  const prisma = createPrismaClient(config.DATABASE_URL);
  // A API só ENFILEIRA jobs (dentro das transações); quem processa é o worker.
  const boss = createQueue({
    connectionString: config.DATABASE_URL,
    role: "api",
    onError: (err) => app.log.error({ err }, "erro na fila"),
  });
  const app = await buildApp(config, {
    deps: {
      prisma,
      boss,
      encryptor: createEncryptor(config),
      storage: createStorageProvider(config),
    },
    readinessChecks: {
      database: async () => {
        await prisma.$queryRaw`SELECT 1`;
      },
      queue: async () => {
        if (!(await boss.getQueue(QUEUE.emailSend))) throw new Error("fila de e-mail ausente");
      },
    },
  });
  app.addHook("onClose", async () => {
    await boss.stop({ graceful: false });
    await prisma.$disconnect();
  });

  await boss.start();
  await ensureQueues(boss);

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "encerrando");
    await app.close();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ host: config.API_HOST, port: config.API_PORT });
}

await main();
