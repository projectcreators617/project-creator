/**
 * Avisos do provedor de pagamento (§10.8):
 * 1. a assinatura é conferida sobre o corpo cru; inválido é recusado e registrado;
 * 2. o aviso é guardado uma única vez por (provedor, id do evento): repetido responde
 *    sucesso sem fazer nada;
 * 3. o processamento vai para a fila na mesma transação (resposta rápida ao provedor);
 * 4. o worker aplica o estado; aviso antigo nunca volta o estado da cobrança.
 */
import { fromPrisma, type PgBoss } from "pg-boss";
import type { Prisma, PrismaClient } from "@pc/db";
import { QUEUE } from "../../jobs/queue.js";
import { WebhookSignatureError, type PaymentProvider } from "../../providers/payments/index.js";
import { applyChargeUpdate } from "./payments.service.js";

export interface WebhookDeps {
  prisma: PrismaClient;
  boss: PgBoss;
  provider: PaymentProvider;
}

export interface PaymentWebhookJobData {
  webhookEventId: string;
}

export type IngestResult =
  | { accepted: false; reason: string }
  | { accepted: true; duplicate: boolean; webhookEventId: string };

export async function ingestWebhook(
  deps: WebhookDeps,
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
): Promise<IngestResult> {
  let event;
  try {
    event = deps.provider.verifyWebhook(rawBody, headers);
  } catch (error) {
    if (!(error instanceof WebhookSignatureError)) throw error;
    // Registrado sem o corpo: o conteúdo de um aviso falso não é confiável nem útil.
    await deps.prisma.webhookEvent.create({
      data: {
        provider: deps.provider.name,
        status: "REJECTED",
        payload: { bytes: Buffer.byteLength(rawBody) },
        note: error.message,
      },
    });
    return { accepted: false, reason: error.message };
  }

  return deps.prisma.$transaction(async (tx) => {
    const inserted = await tx.webhookEvent.createMany({
      data: [
        {
          provider: deps.provider.name,
          eventId: event.id,
          type: event.type,
          status: "RECEIVED",
          payload: JSON.parse(rawBody) as Prisma.InputJsonValue,
          occurredAt: event.occurredAt,
        },
      ],
      skipDuplicates: true,
    });
    const row = await tx.webhookEvent.findUniqueOrThrow({
      where: { provider_eventId: { provider: deps.provider.name, eventId: event.id } },
      select: { id: true },
    });
    if (inserted.count === 0) return { accepted: true, duplicate: true, webhookEventId: row.id };
    const data: PaymentWebhookJobData = { webhookEventId: row.id };
    await deps.boss.send(QUEUE.paymentWebhook, data, { db: fromPrisma(tx) });
    return { accepted: true, duplicate: false, webhookEventId: row.id };
  });
}

export type WebhookProcessResult = "PROCESSED" | "IGNORED" | "ALREADY_DONE";

/** Processa um aviso guardado. Idempotente: aviso já processado não é aplicado de novo. */
export async function processWebhookEvent(
  deps: Pick<WebhookDeps, "prisma" | "provider">,
  data: PaymentWebhookJobData,
): Promise<WebhookProcessResult> {
  await deps.prisma.webhookEvent.updateMany({
    where: { id: data.webhookEventId, processedAt: null },
    data: { attempts: { increment: 1 } },
  });
  return deps.prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "WebhookEvent" WHERE "id" = ${data.webhookEventId}::uuid FOR UPDATE`;
    if (locked.length === 0) throw new Error(`Aviso ${data.webhookEventId} não existe.`);
    const row = await tx.webhookEvent.findUniqueOrThrow({ where: { id: data.webhookEventId } });
    if (row.processedAt || row.status !== "RECEIVED") return "ALREADY_DONE";

    const event = deps.provider.parseStoredEvent(row.payload);
    let status: "PROCESSED" | "IGNORED" = "IGNORED";
    let note = `Tipo de aviso não tratado: ${event.type}.`;
    if (event.type.startsWith("charge.") && event.charge) {
      const outcome = await applyChargeUpdate(tx, {
        provider: row.provider,
        charge: event.charge,
        occurredAt: event.occurredAt,
        source: "webhook",
      });
      if (outcome.kind === "applied") {
        status = "PROCESSED";
        note = `${outcome.from} → ${outcome.to}${outcome.late ? " (fora de hora)" : ""}`;
      } else {
        note = outcome.reason;
      }
    }
    await tx.webhookEvent.update({
      where: { id: row.id },
      data: { status, note, processedAt: new Date() },
    });
    return status;
  });
}
