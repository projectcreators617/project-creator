/**
 * Processo de jobs (separado da API). Processa a fila; nunca recebe tráfego HTTP.
 * Uso local: pnpm --filter @pc/api dev:worker
 */
import pino from "pino";
import { loadConfig, ConfigError } from "./config/env.js";
import { processEmailJob, type EmailJobData } from "./jobs/email.job.js";
import { createQueue, ensureQueues, QUEUE } from "./jobs/queue.js";
import { createEmailProvider } from "./providers/email/index.js";
import { createEncryptor } from "./shared/security/index.js";
import { REDACT_PATHS } from "./shared/logger.js";

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }

  const log = pino({
    level: config.LOG_LEVEL,
    base: { process: "worker" },
    redact: { paths: REDACT_PATHS, censor: "[removido]" },
  });
  const encryptor = createEncryptor(config);
  const provider = createEmailProvider(config);
  const boss = createQueue({
    connectionString: config.DATABASE_URL,
    role: "worker",
    onError: (err) => log.error({ err }, "erro na fila"),
  });

  await boss.start();
  await ensureQueues(boss);

  await boss.work<EmailJobData>(QUEUE.emailSend, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const jobLog = log.child({ jobId: job.id, queue: job.name, attempt: job.retryCount + 1 });
    try {
      const result = await processEmailJob({ provider, encryptor }, job.data);
      jobLog.info(
        { provider: provider.name, providerMessageId: result.providerMessageId },
        "e-mail enviado",
      );
    } catch (err) {
      // Registrar e relançar: a fila agenda nova tentativa (ou manda para dead-letter).
      jobLog.warn({ err }, "falha ao enviar e-mail");
      throw err;
    }
  });

  log.info({ queues: [QUEUE.emailSend], emailProvider: provider.name }, "worker iniciado");

  const shutdown = async (signal: string) => {
    log.info({ signal }, "encerrando worker");
    await boss.stop({ graceful: true, timeout: 20_000 });
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}

await main();
