/**
 * Ciclo de cobrança da assinatura (§9.2), rodado pelo worker. Cada passo é idempotente:
 * rodar de novo, ou dois workers ao mesmo tempo, não cobra nem muda nada a mais (as
 * chaves das cobranças são determinísticas e as transições conferem o estado travado).
 *
 * 1. Cancelada no fim do período: terminou o período → encerrada.
 * 2. Pix: cobrança da renovação gerada `pixRenewalLeadDays` antes do vencimento, válida até
 *    o fim da carência, com aviso por e-mail e no app.
 * 3. Cartão: cobrado no vencimento, com o token do provedor guardado na assinatura.
 * 4. Venceu sem pagamento confirmado → atrasada (PAST_DUE), com aviso.
 * 5. Atrasada sem cobrança pendente (ex.: cartão recusado) → gera um Pix até o fim da carência.
 * 6. Carência esgotada: cancela no provedor o que estiver pendente; se nada foi pago → encerrada.
 */
import type { PaymentMethod, Prisma, PrismaClient, SubscriptionModel } from "@pc/db";
import type { PaymentProvider } from "../../providers/payments/index.js";
import { applyChargeUpdate, createCharge } from "../payments/payments.service.js";
import { getFinanceParameters } from "../settings/settings.service.js";
import { recordSubscriptionNotice } from "./subscription-notices.js";
import { transitionSubscription } from "./subscription-transitions.js";

export interface BillingDeps {
  prisma: PrismaClient;
  provider: PaymentProvider;
}

export interface BillingOptions {
  /** Restringe o ciclo a estas assinaturas (testes e reprocessamento pontual). */
  subscriptionIds?: readonly string[];
}

export interface BillingReport {
  periodEnded: number;
  renewalCharges: number;
  pastDue: number;
  graceEnded: number;
}

const DAY_MS = 86_400_000;
const BATCH = 100;

type Running = Pick<
  SubscriptionModel,
  "id" | "status" | "method" | "currentPeriodEnd" | "subscriberUserId" | "creatorId" | "amountCents"
> & { providerPaymentToken: string | null };

const runningSelect = {
  id: true,
  status: true,
  method: true,
  currentPeriodEnd: true,
  subscriberUserId: true,
  creatorId: true,
  amountCents: true,
  providerPaymentToken: true,
} as const;

/**
 * Percorre todas as assinaturas do filtro em páginas, pela ordem do id: nenhuma fica de fora
 * quando há mais de uma página, e as que não mudam de estado não voltam para a mesma página.
 */
async function* scan(
  db: PrismaClient,
  where: Prisma.SubscriptionWhereInput,
  options: BillingOptions,
): AsyncGenerator<Running> {
  const scope = options.subscriptionIds ? { id: { in: [...options.subscriptionIds] } } : {};
  let after: string | null = null;
  for (;;) {
    const page: Running[] = await db.subscription.findMany({
      where: { AND: [where, scope, after ? { id: { gt: after } } : {}] },
      select: runningSelect,
      orderBy: { id: "asc" },
      take: BATCH,
    });
    yield* page;
    if (page.length < BATCH) return;
    after = page[page.length - 1]?.id ?? null;
  }
}

/** Cobranças de renovação deste período, por estado. */
async function renewalPayments(db: PrismaClient, subscriptionId: string, periodStart: Date) {
  return db.payment.findMany({
    where: { subscriptionId, periodStart },
    select: { id: true, status: true, method: true, providerChargeId: true },
  });
}

/**
 * Gera a cobrança da renovação. A chave inclui o número da tentativa: a mesma tentativa
 * repetida devolve a mesma cobrança; uma nova tentativa (após recusa ou cancelamento) é outra.
 */
async function chargeRenewal(
  deps: BillingDeps,
  sub: Running,
  periodStart: Date,
  method: PaymentMethod,
  expiresAt: Date | null,
): Promise<{ id: string; created: boolean }> {
  const previous = await renewalPayments(deps.prisma, sub.id, periodStart);
  const attempt = previous.filter((payment) => payment.method === method).length + 1;
  const key = `subscription:${sub.id}:renewal:${periodStart.toISOString()}:${method.toLowerCase()}:${attempt}`;
  const payment = await createCharge(deps, {
    payerUserId: sub.subscriberUserId,
    creatorId: sub.creatorId,
    subscriptionId: sub.id,
    periodStart,
    expiresAt,
    amountCents: sub.amountCents,
    method,
    ...(method === "CARD" && sub.providerPaymentToken
      ? { cardToken: sub.providerPaymentToken }
      : {}),
    description: `Renovação da assinatura ${sub.id}`,
    idempotencyKey: key,
  });
  return { id: payment.id, created: !previous.some((item) => item.id === payment.id) };
}

async function noticeRenewalCharge(deps: BillingDeps, subscriptionId: string, paymentId: string) {
  await deps.prisma.$transaction((tx) =>
    recordSubscriptionNotice(tx, { subscriptionId, kind: "RENEWAL_CHARGE_CREATED", paymentId }),
  );
}

/** Um passo de transição, conferindo o estado de novo dentro da transação. */
async function transitionIf(
  deps: BillingDeps,
  sub: Running,
  expected: SubscriptionModel["status"],
  event: "PERIOD_ENDED" | "RENEWAL_FAILED" | "GRACE_ENDED",
  reason: string,
  now: Date,
): Promise<boolean> {
  return deps.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "id" = ${sub.id}::uuid FOR UPDATE`;
    const current = await tx.subscription.findUniqueOrThrow({
      where: { id: sub.id },
      select: { status: true, currentPeriodEnd: true },
    });
    if (
      current.status !== expected ||
      current.currentPeriodEnd?.getTime() !== sub.currentPeriodEnd?.getTime()
    ) {
      return false;
    }
    await transitionSubscription(tx, {
      subscriptionId: sub.id,
      event,
      reason,
      source: "SYSTEM",
      occurredAt: now,
    });
    return true;
  });
}

export async function runSubscriptionBilling(
  deps: BillingDeps,
  now = new Date(),
  options: BillingOptions = {},
): Promise<BillingReport> {
  const finance = await getFinanceParameters(deps.prisma);
  const graceMs = finance.pastDueGraceDays * DAY_MS;
  const report: BillingReport = { periodEnded: 0, renewalCharges: 0, pastDue: 0, graceEnded: 0 };

  // 1. Canceladas cujo período terminou.
  const ended = scan(
    deps.prisma,
    { status: "CANCELED_AT_PERIOD_END", currentPeriodEnd: { lte: now } },
    options,
  );
  for await (const sub of ended) {
    if (
      await transitionIf(
        deps,
        sub,
        "CANCELED_AT_PERIOD_END",
        "PERIOD_ENDED",
        "Fim do período pago.",
        now,
      )
    ) {
      report.periodEnded += 1;
    }
  }

  // 2 e 3. Ativas perto do vencimento (Pix) ou vencidas (cartão) sem renovação em andamento.
  const leadEdge = new Date(now.getTime() + finance.pixRenewalLeadDays * DAY_MS);
  const due = scan(
    deps.prisma,
    {
      status: "ACTIVE",
      OR: [
        { method: "PIX", currentPeriodEnd: { lte: leadEdge } },
        { method: "CARD", currentPeriodEnd: { lte: now } },
      ],
    },
    options,
  );
  for await (const sub of due) {
    const periodStart = sub.currentPeriodEnd;
    if (!periodStart) continue;
    const payments = await renewalPayments(deps.prisma, sub.id, periodStart);
    if (
      payments.some((payment) => payment.status === "PENDING" || payment.status === "CONFIRMED")
    ) {
      continue;
    }
    // Cartão sem token reutilizável (não deveria acontecer) ou já recusado: segue para o Pix.
    const useCard =
      sub.method === "CARD" &&
      !!sub.providerPaymentToken &&
      !payments.some((payment) => payment.method === "CARD");
    if (useCard) {
      await chargeRenewal(deps, sub, periodStart, "CARD", null);
      report.renewalCharges += 1;
      continue;
    }
    if (sub.method === "PIX") {
      const charge = await chargeRenewal(
        deps,
        sub,
        periodStart,
        "PIX",
        new Date(periodStart.getTime() + graceMs),
      );
      if (charge.created) {
        await noticeRenewalCharge(deps, sub.id, charge.id);
        report.renewalCharges += 1;
      }
    }
  }

  // 4. Venceram sem renovação confirmada.
  const overdue = scan(deps.prisma, { status: "ACTIVE", currentPeriodEnd: { lte: now } }, options);
  for await (const sub of overdue) {
    if (
      await transitionIf(
        deps,
        sub,
        "ACTIVE",
        "RENEWAL_FAILED",
        "Venceu sem pagamento da renovação.",
        now,
      )
    ) {
      report.pastDue += 1;
    }
  }

  // 5 e 6. Atrasadas: Pix para quitar durante a carência; carência esgotada encerra.
  const late = scan(deps.prisma, { status: "PAST_DUE" }, options);
  for await (const sub of late) {
    const periodStart = sub.currentPeriodEnd;
    if (!periodStart) continue;
    const graceEnd = new Date(periodStart.getTime() + graceMs);
    const payments = await renewalPayments(deps.prisma, sub.id, periodStart);
    const pending = payments.filter((payment) => payment.status === "PENDING");

    if (now < graceEnd) {
      if (pending.length === 0 && !payments.some((payment) => payment.status === "CONFIRMED")) {
        const charge = await chargeRenewal(deps, sub, periodStart, "PIX", graceEnd);
        if (charge.created) {
          await noticeRenewalCharge(deps, sub.id, charge.id);
          report.renewalCharges += 1;
        }
      }
      continue;
    }

    // Carência esgotada: o provedor diz se algo foi pago no último instante.
    for (const payment of pending) {
      if (!payment.providerChargeId) continue;
      const charge = await deps.provider.cancelCharge(payment.providerChargeId);
      await deps.prisma.$transaction((tx) =>
        applyChargeUpdate(tx, {
          provider: deps.provider.name,
          charge,
          occurredAt: charge.updatedAt,
          source: "provider_query",
        }),
      );
    }
    if (
      await transitionIf(
        deps,
        sub,
        "PAST_DUE",
        "GRACE_ENDED",
        "Carência esgotada sem pagamento.",
        now,
      )
    ) {
      report.graceEnded += 1;
    }
  }
  return report;
}
