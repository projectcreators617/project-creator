/**
 * Transições da assinatura (§9.2). Toda mudança de estado passa por `transitionSubscription`,
 * que trava a linha, confere a transição na máquina de estados e grava o histórico
 * (SubscriptionEvent) e a auditoria na mesma transação.
 */
import type { PaymentStatus, Prisma, SubscriptionEventSource, SubscriptionModel } from "@pc/db";
import { recordAudit } from "../audit/audit.service.js";
import {
  addBillingMonth,
  nextSubscriptionStatus,
  type SubscriptionEvent,
} from "./subscription-state.js";

export interface TransitionInput {
  subscriptionId: string;
  event: SubscriptionEvent;
  reason: string;
  source: SubscriptionEventSource;
  sourceId?: string | null;
  actorUserId?: string | null;
  occurredAt: Date;
}

/**
 * Aplica um evento à assinatura. Trava a linha até o fim da transação; transição fora da
 * tabela lança InvalidSubscriptionTransitionError (nunca muda o estado "no grito").
 */
export async function transitionSubscription(
  tx: Prisma.TransactionClient,
  input: TransitionInput,
): Promise<SubscriptionModel> {
  await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "id" = ${input.subscriptionId}::uuid FOR UPDATE`;
  const current = await tx.subscription.findUniqueOrThrow({ where: { id: input.subscriptionId } });
  const to = nextSubscriptionStatus(current.status, input.event);
  const at = input.occurredAt;

  const data: Prisma.SubscriptionUpdateInput = { status: to };
  switch (input.event) {
    case "FIRST_PAYMENT_CONFIRMED":
      data.currentPeriodStart = at;
      data.currentPeriodEnd = addBillingMonth(at);
      data.activatedAt = at;
      break;
    case "USER_CANCELED":
      data.canceledAt = at;
      break;
    case "USER_REACTIVATED":
      data.canceledAt = null;
      break;
    case "FIRST_PAYMENT_FAILED":
    case "GRACE_ENDED":
    case "PERIOD_ENDED":
    case "REFUNDED":
    case "CHARGEBACK":
      data.endedAt = at;
      break;
    case "RENEWAL_PAID":
    case "RENEWAL_FAILED":
      // Renovação (novo período) entra na T6, com a cobrança de renovação.
      break;
  }
  const updated = await tx.subscription.update({ where: { id: current.id }, data });
  await tx.subscriptionEvent.create({
    data: {
      subscriptionId: current.id,
      fromStatus: current.status,
      toStatus: to,
      reason: input.reason,
      source: input.source,
      sourceId: input.sourceId ?? null,
      actorUserId: input.actorUserId ?? null,
      occurredAt: at,
    },
  });
  await recordAudit(tx, {
    action: `subscription.${to.toLowerCase()}`,
    actorType: input.actorUserId ? "USER" : "SYSTEM",
    actorUserId: input.actorUserId ?? null,
    resourceType: "Subscription",
    resourceId: current.id,
    before: { status: current.status },
    after: { status: to, event: input.event, source: input.source },
  });
  return updated;
}

/**
 * O que a cobrança muda na assinatura. Chamada por applyChargeUpdate, na mesma transação
 * em que o estado da cobrança mudou.
 */
export async function onSubscriptionPaymentChanged(
  tx: Prisma.TransactionClient,
  payment: { id: string; subscriptionId: string | null },
  to: PaymentStatus,
  occurredAt: Date,
): Promise<void> {
  if (!payment.subscriptionId) return;
  const subscription = await tx.subscription.findUniqueOrThrow({
    where: { id: payment.subscriptionId },
    select: { id: true, status: true },
  });
  if (subscription.status !== "PENDING_PAYMENT") {
    if (to === "CONFIRMED") {
      // Dinheiro chegou para uma assinatura que já terminou (prazo esgotado): não reabre
      // a assinatura (transição inexistente). Fica registrado para reembolso na conciliação (T7).
      await recordAudit(tx, {
        action: "subscription.payment_after_end",
        actorType: "SYSTEM",
        resourceType: "Subscription",
        resourceId: subscription.id,
        after: { paymentId: payment.id, status: subscription.status },
      });
    }
    return;
  }
  if (to === "PENDING") return;
  await transitionSubscription(tx, {
    subscriptionId: subscription.id,
    event: to === "CONFIRMED" ? "FIRST_PAYMENT_CONFIRMED" : "FIRST_PAYMENT_FAILED",
    reason:
      to === "CONFIRMED"
        ? "Primeira cobrança confirmada pelo provedor."
        : `Primeira cobrança ${to === "FAILED" ? "recusada" : to === "EXPIRED" ? "expirada" : "cancelada"}.`,
    source: "PAYMENT",
    sourceId: payment.id,
    occurredAt,
  });
}
