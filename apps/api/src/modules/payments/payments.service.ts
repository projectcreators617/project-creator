/**
 * Cobranças (§10.2, §10.8). O estado só muda pelo que o provedor confirma: resposta da
 * criação, aviso validado ou consulta. Confirmação grava a divisão e os lançamentos no
 * ledger na mesma transação (§10.6), e a assinatura da cobrança muda junto (§9.2).
 */
import type { PaymentStatus, Prisma, PrismaClient } from "@pc/db";
import {
  ProviderRequestError,
  type PaymentProvider,
  type ProviderCharge,
} from "../../providers/payments/index.js";
import { recordAudit } from "../audit/audit.service.js";
import { recordPaymentCapture, recordPaymentReturn } from "../ledger/ledger.service.js";
import { getFinanceParameters } from "../settings/settings.service.js";
import { onSubscriptionPaymentChanged } from "../subscriptions/subscription-transitions.js";
import { paymentTransition, STATUS_FROM_PROVIDER } from "./payment-state.js";

export interface PaymentDeps {
  prisma: PrismaClient;
  provider: PaymentProvider;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ChargeUpdateOutcome =
  | { kind: "applied"; paymentId: string; from: PaymentStatus; to: PaymentStatus; late: boolean }
  | { kind: "ignored"; paymentId: string | null; reason: string };

export type ChargeUpdateSource = "provider_response" | "webhook" | "provider_query";

/**
 * Reembolso pedido por nós e confirmado pelo provedor: conclui o pedido. Sem pedido (o
 * provedor devolveu por conta própria), só a cobrança e o ledger registram.
 */
async function settleRefund(
  tx: Prisma.TransactionClient,
  paymentId: string,
  ledgerTransactionId: string,
  completedAt: Date,
) {
  const refund = await tx.refund.findUnique({
    where: { paymentId },
    select: { id: true, status: true },
  });
  if (!refund || refund.status === "SUCCEEDED") return;
  if (refund.status === "FAILED") {
    // Recusado antes e concluído depois: volta a "pedido" para poder concluir (regra do banco).
    await tx.refund.update({ where: { id: refund.id }, data: { status: "REQUESTED" } });
  }
  await tx.refund.update({
    where: { id: refund.id },
    data: { status: "SUCCEEDED", completedAt, ledgerTransactionId, failureReason: null },
  });
}

/**
 * Aplica o estado que o provedor informou. Trava a cobrança até o fim da transação: dois
 * avisos simultâneos da mesma cobrança são aplicados um depois do outro.
 */
export async function applyChargeUpdate(
  tx: Prisma.TransactionClient,
  input: {
    provider: string;
    charge: ProviderCharge;
    occurredAt: Date;
    source: ChargeUpdateSource;
  },
): Promise<ChargeUpdateOutcome> {
  const { charge } = input;
  if (!UUID.test(charge.reference)) {
    return { kind: "ignored", paymentId: null, reason: "Referência desconhecida." };
  }
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Payment" WHERE "id" = ${charge.reference}::uuid FOR UPDATE`;
  if (locked.length === 0) {
    return { kind: "ignored", paymentId: null, reason: "Cobrança não encontrada." };
  }
  const payment = await tx.payment.findUniqueOrThrow({ where: { id: charge.reference } });
  const ignore = (reason: string): ChargeUpdateOutcome => ({
    kind: "ignored",
    paymentId: payment.id,
    reason,
  });

  if (payment.provider !== input.provider) return ignore("Aviso de outro provedor.");
  if (payment.providerChargeId && payment.providerChargeId !== charge.id) {
    return ignore("Cobrança do provedor não confere com a nossa.");
  }
  if (charge.amountCents !== payment.amountCents) {
    // Divergência de valor nunca é aplicada: fica registrada para a conciliação (T7).
    return ignore(
      `Valor divergente: provedor ${charge.amountCents}, nosso ${payment.amountCents}.`,
    );
  }
  if (payment.lastEventAt && input.occurredAt < payment.lastEventAt) {
    return ignore("Aviso mais antigo que o último aplicado.");
  }

  const to = STATUS_FROM_PROVIDER[charge.status];
  const transition = paymentTransition(payment.status, to);
  if (transition.kind === "same") return ignore("Sem mudança de estado.");
  if (transition.kind === "invalid") {
    return ignore(`Transição não permitida: ${payment.status} → ${to}.`);
  }

  const base = {
    status: to,
    lastEventAt: input.occurredAt,
    providerChargeId: charge.id,
  };
  if (to === "CONFIRMED") {
    if (charge.feeCents === null) throw new Error(`Provedor não informou a taxa de ${charge.id}.`);
    const capture = await recordPaymentCapture(tx, {
      idempotencyKey: `payment:${payment.id}:captured`,
      description: `Pagamento ${payment.id}`,
      creatorId: payment.creatorId,
      grossCents: payment.amountCents,
      providerFeeCents: charge.feeCents,
      occurredAt: input.occurredAt,
    });
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        ...base,
        confirmedAt: input.occurredAt,
        providerFeeCents: charge.feeCents,
        ledgerTransactionId: capture.id,
        lateConfirmation: transition.late,
        failedAt: null,
        failureReason: null,
      },
    });
  } else if (to === "REFUNDED" || to === "CHARGED_BACK") {
    // Só vem de confirmado (paymentTransition): a captura existe no ledger.
    if (!payment.ledgerTransactionId) throw new Error(`Cobrança ${payment.id} sem captura.`);
    const kind = to === "REFUNDED" ? "REFUND" : "CHARGEBACK";
    const posted = await recordPaymentReturn(tx, {
      kind,
      captureTransactionId: payment.ledgerTransactionId,
      released: payment.balanceReleasedAt !== null,
      idempotencyKey: `payment:${payment.id}:${kind.toLowerCase()}`,
      description:
        to === "REFUNDED"
          ? `Reembolso do pagamento ${payment.id}`
          : `Contestação do pagamento ${payment.id}`,
      occurredAt: input.occurredAt,
    });
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        ...base,
        ...(to === "REFUNDED"
          ? { refundedAt: input.occurredAt }
          : { chargedBackAt: input.occurredAt }),
      },
    });
    if (to === "REFUNDED") {
      await settleRefund(tx, payment.id, posted.id, input.occurredAt);
    } else {
      await tx.chargeback.create({
        data: {
          paymentId: payment.id,
          amountCents: payment.amountCents,
          isTest: payment.isTest,
          ledgerTransactionId: posted.id,
          occurredAt: input.occurredAt,
        },
      });
    }
  } else {
    await tx.payment.update({
      where: { id: payment.id },
      data:
        to === "FAILED"
          ? {
              ...base,
              failedAt: input.occurredAt,
              failureReason: charge.failureReason ?? "Recusado pelo provedor.",
            }
          : base,
    });
  }
  await onSubscriptionPaymentChanged(tx, payment, to, input.occurredAt);
  await recordAudit(tx, {
    action: `payment.${to.toLowerCase()}`,
    actorType: "SYSTEM",
    resourceType: "Payment",
    resourceId: payment.id,
    before: { status: payment.status },
    after: { status: to, source: input.source, late: transition.late },
  });
  return {
    kind: "applied",
    paymentId: payment.id,
    from: payment.status,
    to,
    late: transition.late,
  };
}

export interface CreateChargeInput {
  payerUserId: string;
  creatorId: string;
  /** Assinatura que a cobrança paga (null: cobrança avulsa, modelo preparado). */
  subscriptionId: string | null;
  /** Renovação: início do período que a cobrança paga. Nulo na primeira cobrança. */
  periodStart?: Date | null;
  /** Pix: prazo de pagamento. Sem ele, o padrão da primeira cobrança (configuração). */
  expiresAt?: Date | null;
  amountCents: number;
  method: "PIX" | "CARD";
  /** Token do cartão gerado no navegador pelo SDK do provedor (nunca o número). */
  cardToken?: string;
  description: string;
  /** Mesma chave devolve a mesma cobrança, sem cobrar de novo (§10.8). */
  idempotencyKey: string;
}

/** Cria a cobrança aqui e no provedor. Usada pelo checkout. */
export async function createCharge(deps: PaymentDeps, input: CreateChargeInput) {
  const existing = await deps.prisma.payment.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) return existing;

  const finance = await getFinanceParameters(deps.prisma);
  const expiresAt =
    input.method === "PIX"
      ? (input.expiresAt ?? new Date(Date.now() + finance.firstPaymentExpiryHours * 3_600_000))
      : null;
  const payment = await deps.prisma.payment.create({
    data: {
      payerUserId: input.payerUserId,
      creatorId: input.creatorId,
      subscriptionId: input.subscriptionId,
      periodStart: input.periodStart ?? null,
      method: input.method,
      amountCents: input.amountCents,
      isTest: deps.provider.sandbox,
      provider: deps.provider.name,
      expiresAt,
      idempotencyKey: input.idempotencyKey,
    },
  });

  let charge: ProviderCharge;
  try {
    const common = {
      reference: payment.id,
      amountCents: payment.amountCents,
      description: input.description,
      // A chamada ao provedor também é idempotente: repetir não cria outra cobrança.
      idempotencyKey: `payment:${payment.id}`,
    };
    charge =
      input.method === "PIX"
        ? await deps.provider.createPixCharge({ ...common, expiresAt: expiresAt ?? new Date() })
        : await deps.provider.createCardCharge({ ...common, cardToken: input.cardToken ?? "" });
  } catch (error) {
    if (!(error instanceof ProviderRequestError)) throw error;
    // O provedor recusou o pedido: a cobrança não existe lá (e a assinatura não começa).
    return deps.prisma.$transaction(async (tx) => {
      const failedAt = new Date();
      const failed = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: "FAILED",
          failedAt,
          lastEventAt: failedAt,
          failureReason: "O provedor recusou a criação da cobrança.",
        },
      });
      await onSubscriptionPaymentChanged(tx, failed, "FAILED", failedAt);
      return failed;
    });
  }

  await deps.prisma.$transaction(async (tx) => {
    await tx.payment.update({
      where: { id: payment.id },
      data: { providerChargeId: charge.id, pixCopyPaste: charge.pixCopyPaste },
    });
    if (charge.status !== "PENDING") {
      await applyChargeUpdate(tx, {
        provider: deps.provider.name,
        charge,
        occurredAt: charge.updatedAt,
        source: "provider_response",
      });
    }
  });
  return deps.prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
}

/** Consulta o provedor e aplica o estado dele (usada quando o aviso não chega). */
export async function syncPaymentFromProvider(
  deps: PaymentDeps,
  paymentId: string,
): Promise<ChargeUpdateOutcome> {
  const payment = await deps.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  if (!payment.providerChargeId) {
    return { kind: "ignored", paymentId, reason: "Cobrança ainda sem id no provedor." };
  }
  const charge = await deps.provider.getCharge(payment.providerChargeId);
  return deps.prisma.$transaction((tx) =>
    applyChargeUpdate(tx, {
      provider: deps.provider.name,
      charge,
      occurredAt: charge.updatedAt,
      source: "provider_query",
    }),
  );
}
