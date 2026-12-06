/**
 * Reembolsos (D51, D52, §10.8). O pedido é gravado primeiro (`Refund`, como outbox) e depois
 * enviado ao provedor; o estado da cobrança só muda quando o provedor confirma
 * (`applyChargeUpdate`, que faz o estorno no ledger e encerra a assinatura quando cabe).
 * O que não sair na hora (falha de rede, worker parado) o job de reembolsos envia depois.
 */
import type { Prisma, PrismaClient, RefundReason } from "@pc/db";
import { ProviderRequestError, type PaymentProvider } from "../../providers/payments/index.js";
import type { RequestMeta } from "../../shared/db.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { applyChargeUpdate } from "../payments/payments.service.js";
import { openIssue } from "../reconciliation/reconciliation-issues.js";
import { getFinanceParameters } from "../settings/settings.service.js";

export interface RefundDeps {
  prisma: PrismaClient;
  provider: PaymentProvider;
}

const DAY_MS = 86_400_000;

/** Estados da assinatura em que a primeira cobrança ainda garante o acesso. */
const WITH_ACCESS = new Set(["ACTIVE", "CANCELED_AT_PERIOD_END"]);

export interface RefundWindow {
  paymentId: string;
  until: Date;
}

/**
 * Até quando cada assinatura pode ter a primeira cobrança devolvida pelo próprio assinante
 * (D51): cobrança confirmada, não excedente, sem reembolso em curso ou concluído, dentro de
 * `firstChargeRefundDays` da confirmação, com a assinatura ainda no primeiro período. Vale uma vez
 * por plano: quem já foi reembolsado num plano não tem o prazo de novo ao assinar outra vez.
 */
export async function firstChargeRefundWindows(
  prisma: PrismaClient | Prisma.TransactionClient,
  userId: string,
  subscriptions: {
    id: string;
    status: string;
    planId: string;
    activatedAt: Date | null;
    currentPeriodStart: Date | null;
  }[],
  now: Date,
): Promise<Map<string, RefundWindow>> {
  const windows = new Map<string, RefundWindow>();
  // Só enquanto a primeira cobrança é a que paga o período atual (antes de renovar).
  const candidates = subscriptions.filter(
    (sub) =>
      WITH_ACCESS.has(sub.status) &&
      sub.activatedAt !== null &&
      sub.activatedAt.getTime() === sub.currentPeriodStart?.getTime(),
  );
  if (candidates.length === 0) return windows;
  const finance = await getFinanceParameters(prisma);
  const [payments, usedPlans] = await Promise.all([
    prisma.payment.findMany({
      where: {
        subscriptionId: { in: candidates.map((sub) => sub.id) },
        payerUserId: userId,
        periodStart: null,
        status: "CONFIRMED",
        surplus: false,
      },
      select: {
        id: true,
        subscriptionId: true,
        confirmedAt: true,
        refund: { select: { status: true } },
      },
    }),
    prisma.refund.findMany({
      where: {
        reason: "FIRST_CHARGE_WINDOW",
        status: { in: ["REQUESTED", "SUCCEEDED"] },
        payment: {
          payerUserId: userId,
          subscription: { planId: { in: candidates.map((sub) => sub.planId) } },
        },
      },
      select: { payment: { select: { subscription: { select: { planId: true } } } } },
    }),
  ]);
  const plansUsed = new Set(usedPlans.map((refund) => refund.payment.subscription?.planId));
  for (const sub of candidates) {
    if (plansUsed.has(sub.planId)) continue;
    const payment = payments.find((item) => item.subscriptionId === sub.id);
    if (!payment?.confirmedAt) continue;
    if (payment.refund && payment.refund.status !== "FAILED") continue;
    const until = new Date(payment.confirmedAt.getTime() + finance.firstChargeRefundDays * DAY_MS);
    if (now < until) windows.set(sub.id, { paymentId: payment.id, until });
  }
  return windows;
}

/**
 * Grava o pedido (ou reabre um que o provedor recusou). Devolve o id do reembolso.
 * Cobrança já com reembolso em curso ou concluído: conflito.
 */
async function createRefundRequest(
  tx: Prisma.TransactionClient,
  input: {
    paymentId: string;
    reason: RefundReason;
    requestedByUserId: string | null;
    note: string | null;
  },
): Promise<string> {
  await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${input.paymentId}::uuid FOR UPDATE`;
  const payment = await tx.payment.findUniqueOrThrow({
    where: { id: input.paymentId },
    select: { status: true, amountCents: true, isTest: true, refund: true },
  });
  if (payment.status !== "CONFIRMED") {
    throw new ConflictError("Só pagamento confirmado pode ser reembolsado.");
  }
  if (payment.refund) {
    if (payment.refund.status !== "FAILED") {
      throw new ConflictError("Este pagamento já tem um reembolso em andamento ou concluído.");
    }
    await tx.refund.update({ where: { id: payment.refund.id }, data: { status: "REQUESTED" } });
    return payment.refund.id;
  }
  const refund = await tx.refund.create({
    data: {
      paymentId: input.paymentId,
      reason: input.reason,
      amountCents: payment.amountCents,
      isTest: payment.isTest,
      requestedByUserId: input.requestedByUserId,
      note: input.note,
    },
    select: { id: true },
  });
  return refund.id;
}

export type RefundOutcome = "SUCCEEDED" | "PENDING" | "FAILED" | "SKIPPED";

/**
 * Envia ao provedor um reembolso pedido. A chave inclui a tentativa: repetir a mesma
 * tentativa não devolve duas vezes; tentar de novo depois de uma recusa é outro pedido.
 */
export async function processRefund(deps: RefundDeps, refundId: string): Promise<RefundOutcome> {
  const claimed = await deps.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Refund" WHERE "id" = ${refundId}::uuid FOR UPDATE`;
    const refund = await tx.refund.findUniqueOrThrow({
      where: { id: refundId },
      include: { payment: { select: { providerChargeId: true, status: true } } },
    });
    if (refund.status !== "REQUESTED") return null;
    if (refund.payment.status === "REFUNDED") {
      // O provedor já devolveu (aviso chegou antes): applyChargeUpdate concluiu ou concluirá.
      return null;
    }
    const attempts = refund.attempts + 1;
    await tx.refund.update({ where: { id: refundId }, data: { attempts } });
    return { attempts, chargeId: refund.payment.providerChargeId, paymentId: refund.paymentId };
  });
  if (!claimed) return "SKIPPED";
  if (!claimed.chargeId) {
    return markFailed(
      deps,
      refundId,
      claimed.paymentId,
      claimed.attempts,
      "Cobrança sem id no provedor.",
    );
  }

  let charge;
  try {
    charge = await deps.provider.refundCharge({
      chargeId: claimed.chargeId,
      idempotencyKey: `refund:${refundId}:${claimed.attempts}`,
    });
  } catch (error) {
    if (!(error instanceof ProviderRequestError)) throw error;
    return markFailed(deps, refundId, claimed.paymentId, claimed.attempts, error.message);
  }
  if (charge.status !== "REFUNDED") return "PENDING";
  await deps.prisma.$transaction((tx) =>
    applyChargeUpdate(tx, {
      provider: deps.provider.name,
      charge,
      occurredAt: charge.updatedAt,
      source: "provider_response",
    }),
  );
  return "SUCCEEDED";
}

async function markFailed(
  deps: RefundDeps,
  refundId: string,
  paymentId: string,
  attempt: number,
  reason: string,
): Promise<RefundOutcome> {
  await deps.prisma.$transaction(async (tx) => {
    await tx.refund.update({
      where: { id: refundId },
      data: { status: "FAILED", failureReason: reason.slice(0, 500) },
    });
    // A administração vê na fila da conciliação e decide (tentar de novo, devolver por fora).
    await openIssue(tx, {
      kind: "REFUND_FAILED",
      dedupeKey: `refund:${refundId}:${attempt}`,
      paymentId,
      details: { refundId, attempt, reason: reason.slice(0, 300) },
    });
    await recordAudit(tx, {
      action: "refund.failed",
      actorType: "SYSTEM",
      resourceType: "Refund",
      resourceId: refundId,
      after: { attempt, reason: reason.slice(0, 300) },
    });
  });
  return "FAILED";
}

/** Job: envia os reembolsos ainda pedidos (automáticos, ou que não saíram na hora). */
export async function processPendingRefunds(deps: RefundDeps, limit = 50): Promise<number> {
  const pending = await deps.prisma.refund.findMany({
    where: { status: "REQUESTED" },
    orderBy: { createdAt: "asc" },
    select: { id: true },
    take: limit,
  });
  let done = 0;
  for (const refund of pending) {
    if ((await processRefund(deps, refund.id)) === "SUCCEEDED") done += 1;
  }
  return done;
}

/**
 * Pedido do assinante (D51): reembolso integral da primeira cobrança dentro do prazo. A
 * assinatura é encerrada e o acesso revogado quando o provedor confirma a devolução.
 */
export async function requestFirstChargeRefund(
  deps: RefundDeps,
  auth: AuthContext,
  subscriptionId: string,
  meta: RequestMeta,
): Promise<RefundOutcome> {
  const refundId = await deps.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "id" = ${subscriptionId}::uuid FOR UPDATE`;
    const sub = await tx.subscription.findFirst({
      where: { id: subscriptionId, subscriberUserId: auth.userId },
      select: {
        id: true,
        status: true,
        planId: true,
        activatedAt: true,
        currentPeriodStart: true,
      },
    });
    if (!sub) throw new NotFoundError();
    const window = (await firstChargeRefundWindows(tx, auth.userId, [sub], new Date())).get(sub.id);
    if (!window) {
      throw new ConflictError("O prazo para pedir o reembolso desta assinatura já passou.");
    }
    const id = await createRefundRequest(tx, {
      paymentId: window.paymentId,
      reason: "FIRST_CHARGE_WINDOW",
      requestedByUserId: auth.userId,
      note: null,
    });
    await recordAudit(
      tx,
      {
        action: "refund.requested",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "Refund",
        resourceId: id,
        after: { reason: "FIRST_CHARGE_WINDOW", paymentId: window.paymentId, subscriptionId },
      },
      meta,
    );
    return id;
  });
  return processRefund(deps, refundId);
}

/** Reembolso concedido pela administração (D52), com motivo. Qualquer cobrança confirmada. */
export async function adminRefundPayment(
  deps: RefundDeps,
  auth: AuthContext,
  paymentId: string,
  note: string,
  meta: RequestMeta,
): Promise<RefundOutcome> {
  const refundId = await deps.prisma.$transaction(async (tx) => {
    const exists = await tx.payment.findUnique({ where: { id: paymentId }, select: { id: true } });
    if (!exists) throw new NotFoundError();
    const id = await createRefundRequest(tx, {
      paymentId,
      reason: "ADMIN_GRANTED",
      requestedByUserId: auth.userId,
      note,
    });
    await recordAudit(
      tx,
      {
        action: "refund.granted",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "Refund",
        resourceId: id,
        after: { reason: "ADMIN_GRANTED", paymentId, note },
      },
      meta,
    );
    return id;
  });
  return processRefund(deps, refundId);
}
