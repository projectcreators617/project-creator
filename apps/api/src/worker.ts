/**
 * Processo de jobs (separado da API). Processa a fila; nunca recebe tráfego HTTP.
 * Uso local: pnpm --filter @pc/api dev:worker
 */
import pino from "pino";
import { createPrismaClient } from "@pc/db";
import { loadConfig, ConfigError } from "./config/env.js";
import { processEmailJob, type EmailJobData } from "./jobs/email.job.js";
import { cleanupAbandonedUploads, processMediaJob } from "./modules/media/media.job.js";
import { publishDuePosts } from "./modules/posts/posts.service.js";
import { SandboxCsamScanProvider } from "./providers/csam/csam-scan-provider.js";
import { createStorageProvider } from "./providers/storage/index.js";
import { createQueue, ensureQueues, QUEUE } from "./jobs/queue.js";
import { runOpsAlerts } from "./modules/alerts/ops-alerts.service.js";
import { createEmailProvider } from "./providers/email/index.js";
import { createPaymentProvider } from "./providers/payments/index.js";
import {
  processWebhookEvent,
  type PaymentWebhookJobData,
} from "./modules/payments/webhooks.service.js";
import { expireStalePendingSubscriptions } from "./modules/subscriptions/subscriptions.service.js";
import { runSubscriptionBilling } from "./modules/subscriptions/subscription-billing.js";
import { sendSubscriptionEmails } from "./modules/subscriptions/subscription-notices.js";
import { processPendingRefunds } from "./modules/refunds/refunds.service.js";
import { runReconciliation } from "./modules/reconciliation/reconciliation.service.js";
import { processPendingPayouts, releaseDueBalances } from "./modules/payouts/payouts.service.js";
import { runRiskScan } from "./modules/risk/risk.service.js";
import { processDataExports } from "./modules/privacy/data-export.service.js";
import { runDataRetention } from "./modules/privacy/retention.service.js";
import { BRAND } from "@pc/contracts";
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
  const prisma = createPrismaClient(config.DATABASE_URL);
  const storage = createStorageProvider(config);
  // Provedor real de varredura por hash: Fase 6 (D67). Até lá, sandbox.
  const csam = new SandboxCsamScanProvider();
  // O worker só lê avisos já validados: não envia avisos (sem destino de entrega).
  const payments = createPaymentProvider(config, prisma);
  const boss = createQueue({
    connectionString: config.DATABASE_URL,
    role: "worker",
    onError: (err) => log.error({ err }, "erro na fila"),
  });

  await boss.start();
  await ensureQueues(boss);

  // E-mail é o que a pessoa espera na hora (confirmação, senha): vários em paralelo e consulta
  // curta. Com acúmulo (ex.: muitos avisos de uma vez), busca sem pausa até esvaziar.
  const emailWork = {
    batchSize: 1,
    localConcurrency: 4,
    pollingIntervalSeconds: 0.5,
    burstWhenReadyExceeds: 10,
  };
  await boss.work<EmailJobData>(QUEUE.emailSend, emailWork, async ([job]) => {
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

  await boss.work(QUEUE.mediaProcess, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const jobLog = log.child({ jobId: job.id, queue: job.name, attempt: job.retryCount + 1 });
    try {
      const outcome = await processMediaJob({ prisma, storage, csam }, job.data);
      jobLog.info({ outcome }, "mídia processada");
    } catch (err) {
      jobLog.warn({ err }, "falha ao processar mídia");
      throw err;
    }
  });

  await boss.work<PaymentWebhookJobData>(QUEUE.paymentWebhook, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const jobLog = log.child({ jobId: job.id, queue: job.name, attempt: job.retryCount + 1 });
    try {
      const result = await processWebhookEvent({ prisma, provider: payments }, job.data);
      jobLog.info({ result, webhookEventId: job.data.webhookEventId }, "aviso de pagamento");
    } catch (err) {
      jobLog.warn({ err }, "falha ao processar aviso de pagamento");
      throw err;
    }
  });

  // Uma vez por dia (madrugada de Brasília). O pg-boss garante uma execução por horário.
  await boss.schedule(QUEUE.mediaCleanup, "30 3 * * *", null, { tz: "America/Sao_Paulo" });
  await boss.work(QUEUE.mediaCleanup, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const removed = await cleanupAbandonedUploads({ prisma, storage });
    log.info({ jobId: job.id, removed }, "envios abandonados limpos");
  });

  // Posts agendados: confere a cada minuto. O pg-boss garante uma execução por horário.
  await boss.schedule(QUEUE.postPublishDue, "* * * * *", null, { tz: "America/Sao_Paulo" });
  await boss.work(QUEUE.postPublishDue, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const published = await publishDuePosts(prisma);
    if (published > 0) log.info({ jobId: job.id, published }, "posts agendados publicados");
  });

  // Primeira cobrança fora do prazo: confere a cada 5 minutos.
  await boss.schedule(QUEUE.subscriptionPendingExpire, "*/5 * * * *", null, {
    tz: "America/Sao_Paulo",
  });
  await boss.work(QUEUE.subscriptionPendingExpire, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const handled = await expireStalePendingSubscriptions({ prisma, provider: payments });
    if (handled > 0) log.info({ jobId: job.id, handled }, "assinaturas pendentes encerradas");
  });

  // Ciclo de cobrança: renovação, atraso, carência e fim de período.
  await boss.schedule(QUEUE.subscriptionBilling, "*/15 * * * *", null, {
    tz: "America/Sao_Paulo",
  });
  await boss.work(QUEUE.subscriptionBilling, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const report = await runSubscriptionBilling({ prisma, provider: payments });
    log.info({ jobId: job.id, ...report }, "ciclo de cobrança das assinaturas");
  });

  // Avisos de assinatura: o registro nasce com a mudança; o e-mail sai daqui.
  await boss.schedule(QUEUE.subscriptionNotify, "* * * * *", null, { tz: "America/Sao_Paulo" });
  await boss.work(QUEUE.subscriptionNotify, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const sent = await sendSubscriptionEmails({ prisma, boss, encryptor, config });
    if (sent > 0) log.info({ jobId: job.id, sent }, "avisos de assinatura enfileirados");
  });

  // Reembolsos pedidos (automáticos ou que não saíram na hora).
  await boss.schedule(QUEUE.refundProcess, "*/5 * * * *", null, { tz: "America/Sao_Paulo" });
  await boss.work(QUEUE.refundProcess, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const done = await processPendingRefunds({ prisma, provider: payments });
    if (done > 0) log.info({ jobId: job.id, done }, "reembolsos concluídos");
  });

  // Conciliação diária com o provedor, de madrugada.
  await boss.schedule(QUEUE.reconciliationRun, "15 4 * * *", null, { tz: "America/Sao_Paulo" });
  await boss.work(QUEUE.reconciliationRun, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const report = await runReconciliation({ prisma, provider: payments });
    log.info({ jobId: job.id, ...report }, "conciliação com o provedor");
  });

  // Saldo pendente que cumpriu o prazo D33 vira disponível.
  await boss.schedule(QUEUE.balanceRelease, "20 * * * *", null, { tz: "America/Sao_Paulo" });
  await boss.work(QUEUE.balanceRelease, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const released = await releaseDueBalances({ config, prisma, boss, encryptor });
    if (released > 0) log.info({ jobId: job.id, released }, "saldos liberados");
  });

  // Repasses aprovados que ainda não saíram (ou em processamento no provedor).
  await boss.schedule(QUEUE.payoutProcess, "*/5 * * * *", null, { tz: "America/Sao_Paulo" });
  await boss.work(QUEUE.payoutProcess, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const paid = await processPendingPayouts({
      config,
      prisma,
      boss,
      encryptor,
      provider: payments,
    });
    if (paid > 0) log.info({ jobId: job.id, paid }, "repasses pagos");
  });

  // Antifraude: padrões suspeitos viram alerta na fila da administração.
  await boss.schedule(QUEUE.riskScan, "40 * * * *", null, { tz: "America/Sao_Paulo" });
  await boss.work(QUEUE.riskScan, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const opened = await runRiskScan(prisma);
    if (opened > 0) log.warn({ jobId: job.id, opened }, "alertas de antifraude abertos");
  });

  // Cópias de dados pedidas pelos titulares (§14) e limpeza das vencidas.
  await boss.schedule(QUEUE.dataExportRun, "* * * * *", null, { tz: "America/Sao_Paulo" });
  await boss.work(QUEUE.dataExportRun, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const generated = await processDataExports({
      prisma,
      storage,
      boss,
      encryptor,
      config,
      brandName: BRAND.name,
      log,
    });
    if (generated > 0) log.info({ jobId: job.id, generated }, "cópias de dados geradas");
  });

  // Minimização (§14): sessões, links e contadores vencidos saem uma vez por dia.
  await boss.schedule(QUEUE.dataRetention, "50 3 * * *", null, { tz: "America/Sao_Paulo" });
  await boss.work(QUEUE.dataRetention, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const removed = await runDataRetention(prisma);
    log.info({ jobId: job.id, ...removed }, "limpeza de dados vencidos");
  });

  // Alertas operacionais (§18): limites em alerts.parameters, e-mail para ALERT_EMAILS.
  if (config.ALERT_EMAILS.length === 0) log.warn({}, "ALERT_EMAILS vazio: alertas só no log");
  await boss.schedule(QUEUE.opsAlerts, "*/10 * * * *", null, { tz: "America/Sao_Paulo" });
  await boss.work(QUEUE.opsAlerts, { batchSize: 1 }, async ([job]) => {
    if (!job) return;
    await runOpsAlerts({ prisma, boss, encryptor, config, log });
  });

  log.info(
    { queues: Object.values(QUEUE), emailProvider: provider.name, storage: storage.name },
    "worker iniciado",
  );

  const shutdown = async (signal: string) => {
    log.info({ signal }, "encerrando worker");
    await boss.stop({ graceful: true, timeout: 20_000 });
    await prisma.$disconnect();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
}

await main();
