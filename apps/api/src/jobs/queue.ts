import { PgBoss } from "pg-boss";

/**
 * Fila de jobs no próprio PostgreSQL (pg-boss) — PRODUCT_SPEC §2.2, §17, ADR 0007.
 * Jobs criados dentro da transação do Prisma (`fromPrisma(tx)`) funcionam como outbox:
 * só existem se a transação confirmar.
 */
export const QUEUE = Object.freeze({
  emailSend: "email-send",
  /** Confere, processa e varre a mídia enviada (§7.2). */
  mediaProcess: "media-process",
  /** Limpeza diária de envios abandonados (§7.2). */
  mediaCleanup: "media-cleanup",
  /** Publica os posts agendados que chegaram na hora (a cada minuto, §7.1). */
  postPublishDue: "post-publish-due",
  /** Processa um aviso (webhook) de pagamento já validado e guardado (§10.8). */
  paymentWebhook: "payment-webhook",
  /** Encerra assinaturas cuja primeira cobrança passou do prazo (§9.2, a cada 5 minutos). */
  subscriptionPendingExpire: "subscription-pending-expire",
  /** Renovação, atraso, carência e fim de período das assinaturas (§9.2, a cada 15 minutos). */
  subscriptionBilling: "subscription-billing",
  /** Envia por e-mail os avisos de assinatura já registrados (outbox, a cada minuto). */
  subscriptionNotify: "subscription-notify",
  /** Envia ao provedor os reembolsos pedidos que ainda não saíram (a cada 5 minutos). */
  refundProcess: "refund-process",
  /** Conciliação diária com o provedor (§10.9). */
  reconciliationRun: "reconciliation-run",
  /** Saldo pendente que passou do prazo D33 vira disponível (T8). */
  balanceRelease: "balance-release",
  /** Repasses aprovados enviados ao provedor (T8). */
  payoutProcess: "payout-process",
  /** Antifraude: procura padrões suspeitos e alerta a administração (T9). */
  riskScan: "risk-scan",
  /** Gera as cópias de dados pedidas pelos titulares e apaga as vencidas (§14, a cada minuto). */
  dataExportRun: "data-export-run",
  /** Limpeza diária de sessões, links e contadores vencidos (§14, minimização). */
  dataRetention: "data-retention",
  opsAlerts: "ops-alerts",
  /** Jobs que esgotaram as tentativas. Visível no admin (Fase 4); nunca descartado em silêncio. */
  deadLetter: "dead-letter",
});

const DAY = 86_400;

export async function ensureQueues(boss: PgBoss): Promise<void> {
  const existing = new Set<string>();
  for (const name of Object.values(QUEUE)) {
    if (await boss.getQueue(name)) existing.add(name);
  }
  if (!existing.has(QUEUE.deadLetter)) {
    await boss.createQueue(QUEUE.deadLetter, { retentionSeconds: 30 * DAY });
  }
  if (!existing.has(QUEUE.emailSend)) {
    await boss.createQueue(QUEUE.emailSend, {
      retryLimit: 6,
      retryDelay: 30,
      retryBackoff: true,
      retryDelayMax: 3600,
      expireInSeconds: 60,
      // Payload é cifrado, mas não há motivo para guardá-lo além do necessário.
      deleteAfterSeconds: DAY,
      deadLetter: QUEUE.deadLetter,
    });
  }
  if (!existing.has(QUEUE.mediaProcess)) {
    await boss.createQueue(QUEUE.mediaProcess, {
      retryLimit: 5,
      retryDelay: 30,
      retryBackoff: true,
      retryDelayMax: 1800,
      // Vídeo de 1 GB: o hash em fluxo leva alguns minutos em disco lento.
      expireInSeconds: 15 * 60,
      deleteAfterSeconds: 7 * DAY,
      deadLetter: QUEUE.deadLetter,
    });
  }
  if (!existing.has(QUEUE.mediaCleanup)) {
    await boss.createQueue(QUEUE.mediaCleanup, {
      retryLimit: 3,
      retryDelay: 300,
      expireInSeconds: 30 * 60,
      deleteAfterSeconds: 7 * DAY,
      deadLetter: QUEUE.deadLetter,
    });
  }
  if (!existing.has(QUEUE.paymentWebhook)) {
    await boss.createQueue(QUEUE.paymentWebhook, {
      retryLimit: 8,
      retryDelay: 15,
      retryBackoff: true,
      retryDelayMax: 3600,
      expireInSeconds: 120,
      // O aviso fica na tabela WebhookEvent; o job só carrega o id.
      deleteAfterSeconds: 7 * DAY,
      deadLetter: QUEUE.deadLetter,
    });
  }
  if (!existing.has(QUEUE.subscriptionPendingExpire)) {
    await boss.createQueue(QUEUE.subscriptionPendingExpire, {
      retryLimit: 2,
      retryDelay: 60,
      expireInSeconds: 5 * 60,
      deleteAfterSeconds: DAY,
      deadLetter: QUEUE.deadLetter,
    });
  }
  if (!existing.has(QUEUE.subscriptionBilling)) {
    await boss.createQueue(QUEUE.subscriptionBilling, {
      retryLimit: 2,
      retryDelay: 120,
      expireInSeconds: 10 * 60,
      deleteAfterSeconds: DAY,
      deadLetter: QUEUE.deadLetter,
    });
  }
  if (!existing.has(QUEUE.subscriptionNotify)) {
    await boss.createQueue(QUEUE.subscriptionNotify, {
      retryLimit: 2,
      retryDelay: 30,
      expireInSeconds: 5 * 60,
      deleteAfterSeconds: DAY,
      deadLetter: QUEUE.deadLetter,
    });
  }
  if (!existing.has(QUEUE.refundProcess)) {
    await boss.createQueue(QUEUE.refundProcess, {
      retryLimit: 2,
      retryDelay: 60,
      expireInSeconds: 5 * 60,
      deleteAfterSeconds: DAY,
      deadLetter: QUEUE.deadLetter,
    });
  }
  for (const name of [
    QUEUE.balanceRelease,
    QUEUE.payoutProcess,
    QUEUE.riskScan,
    QUEUE.dataExportRun,
    QUEUE.dataRetention,
    QUEUE.opsAlerts,
  ]) {
    if (!existing.has(name)) {
      await boss.createQueue(name, {
        retryLimit: 2,
        retryDelay: 60,
        expireInSeconds: 10 * 60,
        deleteAfterSeconds: DAY,
        deadLetter: QUEUE.deadLetter,
      });
    }
  }
  if (!existing.has(QUEUE.reconciliationRun)) {
    await boss.createQueue(QUEUE.reconciliationRun, {
      retryLimit: 3,
      retryDelay: 600,
      expireInSeconds: 30 * 60,
      deleteAfterSeconds: 7 * DAY,
      deadLetter: QUEUE.deadLetter,
    });
  }
  if (!existing.has(QUEUE.postPublishDue)) {
    await boss.createQueue(QUEUE.postPublishDue, {
      retryLimit: 2,
      retryDelay: 20,
      expireInSeconds: 5 * 60,
      deleteAfterSeconds: DAY,
      deadLetter: QUEUE.deadLetter,
    });
  }
}

export interface CreateQueueOptions {
  connectionString: string;
  /** Identifica o processo nas conexões do PostgreSQL. */
  role: "api" | "worker";
  onError: (error: Error) => void;
}

export function createQueue({ connectionString, role, onError }: CreateQueueOptions): PgBoss {
  const boss = new PgBoss({
    connectionString,
    schema: "pgboss",
    application_name: `pc-${role}`,
    max: role === "api" ? 3 : 5,
  });
  boss.on("error", onError);
  return boss;
}
