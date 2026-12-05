import { createPrismaClient } from "@pc/db";
import { buildApp } from "./app.js";
import { ConfigError, loadConfig } from "./config/env.js";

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
  const app = await buildApp(config, {
    readinessChecks: {
      database: async () => {
        await prisma.$queryRaw`SELECT 1`;
      },
    },
  });
  app.addHook("onClose", async () => {
    await prisma.$disconnect();
  });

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
