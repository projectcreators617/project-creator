/**
 * Transições da assinatura (§9.2). Toda mudança de estado passa por `transitionSubscription`,
 * que trava a linha, confere a transição na máquina de estados e grava o histórico
 * (SubscriptionEvent) e a auditoria na mesma transação.
 */
import type {
  PaymentStatus,
  Prisma,
  SubscriptionEventSource,
  SubscriptionModel,
  SubscriptionNoticeKind,
} from "@pc/db";
import { recordAudit } from "../audit/audit.service.js";
import { getFinanceParameters } from "../settings/settings.service.js";
import { recordSubscriptionNotice } from "./subscription-notices.js";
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
  /** RENEWAL_PAID: início do período pago (o fim do período anterior). */
  periodStart?: Date;
}

/** Aviso de cada evento (§11); sem aviso: renovação paga e reativação. */
const NOTICE_OF: Partial<Record<SubscriptionEvent, SubscriptionNoticeKind>> = {
  FIRST_PAYMENT_CONFIRMED: "ACTIVATED",
  FIRST_PAYMENT_FAILED: "PAYMENT_NOT_CONFIRMED",
  RENEWAL_FAILED: "PAST_DUE",
  USER_CANCELED: "CANCELED",
  GRACE_ENDED: "EXPIRED",
  PERIOD_ENDED: "EXPIRED",
};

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
    case "RENEWAL_PAID": {
      // Novo período começa onde o anterior terminou (os dias de carência não são extras).
      const start = input.periodStart ?? current.currentPeriodEnd;
      if (!start) throw new Error(`Assinatura ${current.id} sem período para renovar.`);
      data.currentPeriodStart = start;
      data.currentPeriodEnd = addBillingMonth(start);
      break;
    }
    case "RENEWAL_FAILED":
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
  const notice = NOTICE_OF[input.event];
  if (notice) {
    await recordSubscriptionNotice(tx, {
      subscriptionId: current.id,
      kind: notice,
      paymentId: input.source === "PAYMENT" ? (input.sourceId ?? null) : null,
    });
  }
  return updated;
}

/**
 * O que a cobrança muda na assinatura. Chamada por applyChargeUpdate, na mesma transação
 * em que o estado da cobrança mudou.
 *
 * - Primeira cobrança (sem período): confirmada ativa; recusada, expirada ou cancelada encerra.
 * - Renovação (com período): confirmada para o período em aberto renova; cartão recusado
 *   depois do vencimento deixa em atraso. Pix vencido ou cancelado fica com os jobs.
 * - Dinheiro que não tem mais onde entrar (assinatura terminada, período já pago) não muda
 *   nada: fica na auditoria para a conciliação e o reembolso (T7, §10.8).
 */
export async function onSubscriptionPaymentChanged(
  tx: Prisma.TransactionClient,
  payment: { id: string; subscriptionId: string | null; periodStart?: Date | null },
  to: PaymentStatus,
  occurredAt: Date,
): Promise<void> {
  if (!payment.subscriptionId || to === "PENDING") return;
  await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "id" = ${payment.subscriptionId}::uuid FOR UPDATE`;
  const subscription = await tx.subscription.findUniqueOrThrow({
    where: { id: payment.subscriptionId },
    select: { id: true, status: true, currentPeriodEnd: true },
  });
  const flag = (action: string) =>
    recordAudit(tx, {
      action,
      actorType: "SYSTEM",
      resourceType: "Subscription",
      resourceId: subscription.id,
      after: { paymentId: payment.id, status: subscription.status },
    });

  const periodStart = payment.periodStart ?? null;
  if (!periodStart) {
    if (subscription.status !== "PENDING_PAYMENT") {
      if (to === "CONFIRMED") await flag("subscription.payment_after_end");
      return;
    }
    const failure = to === "FAILED" ? "recusada" : to === "EXPIRED" ? "expirada" : "cancelada";
    await transitionSubscription(tx, {
      subscriptionId: subscription.id,
      event: to === "CONFIRMED" ? "FIRST_PAYMENT_CONFIRMED" : "FIRST_PAYMENT_FAILED",
      reason:
        to === "CONFIRMED"
          ? "Primeira cobrança confirmada pelo provedor."
          : `Primeira cobrança ${failure}.`,
      source: "PAYMENT",
      sourceId: payment.id,
      occurredAt,
    });
    return;
  }

  const open = subscription.currentPeriodEnd?.getTime() === periodStart.getTime();
  if (to === "CONFIRMED") {
    if (open && (subscription.status === "ACTIVE" || subscription.status === "PAST_DUE")) {
      await transitionSubscription(tx, {
        subscriptionId: subscription.id,
        event: "RENEWAL_PAID",
        reason: "Renovação confirmada pelo provedor.",
        source: "PAYMENT",
        sourceId: payment.id,
        occurredAt,
        periodStart,
      });
      return;
    }
    if (open) {
      // Cancelada ou terminada antes de o dinheiro chegar.
      await flag("subscription.payment_after_end");
      return;
    }
    // Período já pago: pagamento em dobro (§10.8). O que fazer vem da configuração.
    const finance = await getFinanceParameters(tx);
    await flag(`subscription.duplicate_payment.${finance.duplicatePaymentAction.toLowerCase()}`);
    return;
  }
  if (
    to === "FAILED" &&
    open &&
    subscription.status === "ACTIVE" &&
    occurredAt.getTime() >= periodStart.getTime()
  ) {
    await transitionSubscription(tx, {
      subscriptionId: subscription.id,
      event: "RENEWAL_FAILED",
      reason: "Cobrança da renovação recusada.",
      source: "PAYMENT",
      sourceId: payment.id,
      occurredAt,
    });
  }
}
