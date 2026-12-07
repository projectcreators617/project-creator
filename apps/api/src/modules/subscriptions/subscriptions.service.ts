/**
 * Assinaturas (§9): checkout, leitura e direito de acesso. As mudanças de estado ficam em
 * subscription-transitions.ts e são disparadas só pelo backend: cobrança confirmada ou
 * recusada pelo provedor, job ou ação do próprio assinante (T6).
 */
import type { CheckoutSummary, SubscriptionDetail } from "@pc/contracts";
import type { Prisma, PrismaClient, SubscriptionModel } from "@pc/db";
import type { PaymentProvider } from "../../providers/payments/index.js";
import { SANDBOX_CARD_TOKENS } from "../../providers/payments/sandbox-payment-provider.js";
import type { Db, RequestMeta } from "../../shared/db.js";
import { ConflictError, DomainError, NotFoundError } from "../../shared/errors.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { isUniqueViolation } from "../auth/auth.service.js";
import { recordAudit } from "../audit/audit.service.js";
import { visibleCreatorWhere } from "../creators/profile.service.js";
import {
  applyChargeUpdate,
  createCharge,
  syncPaymentFromProvider,
} from "../payments/payments.service.js";
import {
  onSubscriptionPaymentChanged,
  transitionSubscription,
} from "./subscription-transitions.js";
import { assertCardCheckoutAllowed } from "../risk/risk.service.js";
import { getFinanceParameters } from "../settings/settings.service.js";
import { firstChargeRefundWindows } from "../refunds/refunds.service.js";
import {
  addBillingMonth,
  canTransition,
  OPEN_SUBSCRIPTION_STATUSES,
  subscriptionGrantsAccess,
} from "./subscription-state.js";

export interface SubscriptionDeps {
  prisma: PrismaClient;
  provider: PaymentProvider;
}

// --- Acesso --------------------------------------------------------------------------------

/**
 * Planos que dão acesso ao usuário neste criador agora (§9.2). Calculado no servidor a
 * cada leitura, a partir do estado e do período: nada fica guardado no navegador.
 */
export async function accessiblePlanIds(
  db: Db,
  userId: string,
  creatorId: string,
  now = new Date(),
): Promise<Set<string>> {
  const [subscriptions, finance] = await Promise.all([
    db.subscription.findMany({
      where: {
        subscriberUserId: userId,
        creatorId,
        status: { in: ["ACTIVE", "PAST_DUE", "CANCELED_AT_PERIOD_END"] },
      },
      select: { planId: true, status: true, currentPeriodEnd: true },
    }),
    getFinanceParameters(db),
  ]);
  return new Set(
    subscriptions
      .filter((subscription) => subscriptionGrantsAccess(subscription, now, finance))
      .map((subscription) => subscription.planId),
  );
}

// --- Checkout ------------------------------------------------------------------------------

const planForCheckout = {
  prices: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
  creator: {
    select: {
      id: true,
      userId: true,
      handle: true,
      publicName: true,
      status: true,
      kycApprovedAt: true,
    },
  },
} satisfies Prisma.PlanInclude;

async function loadPlanForCheckout(db: Db, planId: string) {
  const plan = await db.plan.findFirst({
    where: { id: planId, creator: visibleCreatorWhere },
    include: planForCheckout,
  });
  if (!plan) throw new NotFoundError();
  const price = plan.prices[0];
  if (!price) throw new Error(`Plano ${plan.id} sem preço.`);
  return { plan, price };
}

type PlanForCheckout = Awaited<ReturnType<typeof loadPlanForCheckout>>["plan"];

/** À venda: plano ativo de criador ativo e com identidade verificada (§15.1). */
function isSellable(plan: PlanForCheckout): boolean {
  return (
    plan.status === "ACTIVE" && plan.creator.status === "ACTIVE" && !!plan.creator.kycApprovedAt
  );
}

async function openSubscription(db: Db, userId: string, creatorId: string) {
  return db.subscription.findFirst({
    where: { subscriberUserId: userId, creatorId, status: { in: [...OPEN_SUBSCRIPTION_STATUSES] } },
    select: { id: true },
  });
}

export async function getCheckoutSummary(
  deps: SubscriptionDeps,
  auth: AuthContext,
  planId: string,
  now = new Date(),
): Promise<CheckoutSummary> {
  const { plan, price } = await loadPlanForCheckout(deps.prisma, planId);
  // Plano fora de venda não é revelado a quem não assina: 404 como se não existisse.
  if (!isSellable(plan) && plan.creator.userId !== auth.userId) throw new NotFoundError();
  const [finance, existing] = await Promise.all([
    getFinanceParameters(deps.prisma),
    openSubscription(deps.prisma, auth.userId, plan.creator.id),
  ]);
  const blocker =
    plan.creator.userId === auth.userId
      ? "self"
      : existing
        ? "exists"
        : isSellable(plan)
          ? null
          : "unavailable";
  return {
    plan: {
      id: plan.id,
      name: plan.name,
      description: plan.description,
      benefits: plan.benefits,
      priceCents: price.amountCents,
      interval: price.interval,
    },
    creator: { handle: plan.creator.handle, publicName: plan.creator.publicName },
    nextChargeAt: addBillingMonth(now).toISOString(),
    policy: {
      firstChargeRefundDays: finance.firstChargeRefundDays,
      pixExpiryHours: finance.firstPaymentExpiryHours,
    },
    methods: ["PIX", "CARD"],
    blocker,
    existingSubscriptionId: existing?.id ?? null,
    sandbox: deps.provider.sandbox,
    sandboxCards: deps.provider.sandbox
      ? [
          { token: SANDBOX_CARD_TOKENS.approve, outcome: "approve" },
          { token: SANDBOX_CARD_TOKENS.decline, outcome: "decline" },
          { token: SANDBOX_CARD_TOKENS.pending, outcome: "pending" },
        ]
      : null,
  };
}

const subscriptionDetailInclude = {
  plan: { select: { id: true, name: true } },
  creator: { select: { handle: true, publicName: true } },
  payments: {
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 1,
    include: { refund: { select: { status: true } } },
  },
} satisfies Prisma.SubscriptionInclude;

type SubscriptionDetailRow = Prisma.SubscriptionGetPayload<{
  include: typeof subscriptionDetailInclude;
}>;

const DAY_MS = 86_400_000;

function toDetail(
  row: SubscriptionDetailRow,
  finance: { pastDueGraceDays: number },
  now: Date,
  refundableUntil: Date | null,
): SubscriptionDetail {
  const payment = row.payments[0];
  const end = row.currentPeriodEnd;
  return {
    id: row.id,
    status: row.status,
    plan: row.plan,
    creator: row.creator,
    amountCents: row.amountCents,
    method: row.method,
    currentPeriodEnd: end?.toISOString() ?? null,
    canceledAt: row.canceledAt?.toISOString() ?? null,
    graceEndsAt:
      row.status === "PAST_DUE" && end
        ? new Date(end.getTime() + finance.pastDueGraceDays * DAY_MS).toISOString()
        : null,
    canCancel: row.status === "ACTIVE",
    canReactivate: row.status === "CANCELED_AT_PERIOD_END" && !!end && now < end,
    refundableUntil: refundableUntil?.toISOString() ?? null,
    payment: payment
      ? {
          id: payment.id,
          status: payment.status,
          method: payment.method,
          amountCents: payment.amountCents,
          pixCopyPaste: payment.status === "PENDING" ? payment.pixCopyPaste : null,
          expiresAt: payment.expiresAt?.toISOString() ?? null,
          failureReason: payment.failureReason,
          refundStatus: payment.refund?.status ?? null,
        }
      : null,
    sandbox: row.isTest,
  };
}

/** Assinatura do próprio usuário. De outra pessoa: 404 (não revela que existe). */
export async function getOwnSubscription(
  deps: SubscriptionDeps,
  auth: AuthContext,
  subscriptionId: string,
): Promise<SubscriptionDetail> {
  const [row, finance] = await Promise.all([
    deps.prisma.subscription.findFirst({
      where: { id: subscriptionId, subscriberUserId: auth.userId },
      include: subscriptionDetailInclude,
    }),
    getFinanceParameters(deps.prisma),
  ]);
  if (!row) throw new NotFoundError();
  const now = new Date();
  const windows = await firstChargeRefundWindows(deps.prisma, auth.userId, [row], now);
  return toDetail(row, finance, now, windows.get(row.id)?.until ?? null);
}

/**
 * Assinaturas do próprio usuário: em aberto primeiro, depois as terminadas mais recentes.
 * Tentativas que nunca começaram (pagamento não confirmado) ficam de fora.
 */
export async function listOwnSubscriptions(
  deps: SubscriptionDeps,
  auth: AuthContext,
): Promise<SubscriptionDetail[]> {
  const [rows, finance] = await Promise.all([
    deps.prisma.subscription.findMany({
      where: {
        subscriberUserId: auth.userId,
        OR: [{ status: { in: [...OPEN_SUBSCRIPTION_STATUSES] } }, { activatedAt: { not: null } }],
      },
      include: subscriptionDetailInclude,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 100,
    }),
    getFinanceParameters(deps.prisma),
  ]);
  const now = new Date();
  const windows = await firstChargeRefundWindows(deps.prisma, auth.userId, rows, now);
  const open = new Set<string>(OPEN_SUBSCRIPTION_STATUSES);
  return rows
    .map((row) => toDetail(row, finance, now, windows.get(row.id)?.until ?? null))
    .sort((a, b) => Number(open.has(b.status)) - Number(open.has(a.status)));
}

/** Cobranças de renovação ainda pendentes (canceladas no provedor ao cancelar a assinatura). */
async function pendingRenewalCharges(db: Db, subscriptionId: string) {
  return db.payment.findMany({
    where: { subscriptionId, status: "PENDING", periodStart: { not: null } },
    select: { id: true, providerChargeId: true },
  });
}

/**
 * Cancelamento pelo assinante (D50): acesso até o fim do período pago, nada mais cobrado.
 * A renovação já gerada (Pix) é cancelada no provedor; se ela tiver sido paga no meio do
 * caminho, o provedor diz, e o pagamento fica marcado como excedente (devolvido ou na
 * conciliação, conforme a configuração).
 */
export async function cancelPendingRenewals(deps: SubscriptionDeps, subscriptionId: string) {
  for (const charge of await pendingRenewalCharges(deps.prisma, subscriptionId)) {
    if (!charge.providerChargeId) continue;
    const result = await deps.provider.cancelCharge(charge.providerChargeId);
    await deps.prisma.$transaction((tx) =>
      applyChargeUpdate(tx, {
        provider: deps.provider.name,
        charge: result,
        occurredAt: result.updatedAt,
        source: "provider_query",
      }),
    );
  }
}

/**
 * Criador suspenso (D53, ADR 0029): nenhuma renovação. Ativas passam a terminar no fim do
 * período pago; em atraso (período não pago) terminam agora. Renovações Pix já geradas são
 * canceladas no provedor. Devolve quantas assinaturas mudaram.
 */
export async function endCreatorSubscriptions(
  deps: SubscriptionDeps,
  creatorId: string,
  actorUserId: string,
  reason: string,
  now = new Date(),
): Promise<number> {
  const open = await deps.prisma.subscription.findMany({
    where: { creatorId, status: { in: ["ACTIVE", "PAST_DUE"] } },
    select: { id: true },
  });
  for (const { id } of open) {
    await deps.prisma.$transaction((tx) =>
      transitionSubscription(tx, {
        subscriptionId: id,
        event: "CREATOR_SUSPENDED",
        reason,
        source: "ADMIN",
        actorUserId,
        occurredAt: now,
      }),
    );
    await cancelPendingRenewals(deps, id);
  }
  return open.length;
}

export async function cancelSubscription(
  deps: SubscriptionDeps,
  auth: AuthContext,
  subscriptionId: string,
  meta: RequestMeta,
): Promise<SubscriptionDetail> {
  await userTransition(deps, auth, subscriptionId, "USER_CANCELED", meta);
  await cancelPendingRenewals(deps, subscriptionId);
  return getOwnSubscription(deps, auth, subscriptionId);
}

/** Desfaz o cancelamento antes do fim do período (§9.2): a renovação volta a acontecer. */
export async function reactivateSubscription(
  deps: SubscriptionDeps,
  auth: AuthContext,
  subscriptionId: string,
  meta: RequestMeta,
): Promise<SubscriptionDetail> {
  await userTransition(deps, auth, subscriptionId, "USER_REACTIVATED", meta);
  return getOwnSubscription(deps, auth, subscriptionId);
}

async function userTransition(
  deps: SubscriptionDeps,
  auth: AuthContext,
  subscriptionId: string,
  event: "USER_CANCELED" | "USER_REACTIVATED",
  meta: RequestMeta,
) {
  await deps.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Subscription" WHERE "id" = ${subscriptionId}::uuid FOR UPDATE`;
    const current = await tx.subscription.findFirst({
      where: { id: subscriptionId, subscriberUserId: auth.userId },
      select: { status: true, currentPeriodEnd: true },
    });
    if (!current) throw new NotFoundError();
    const now = new Date();
    const allowed =
      canTransition(current.status, event) &&
      (event === "USER_CANCELED" || (!!current.currentPeriodEnd && now < current.currentPeriodEnd));
    if (!allowed) {
      throw new ConflictError(
        event === "USER_CANCELED"
          ? "Só uma assinatura ativa pode ser cancelada."
          : "Esta assinatura não pode mais ser reativada.",
      );
    }
    await transitionSubscription(tx, {
      subscriptionId,
      event,
      reason: event === "USER_CANCELED" ? "Cancelada pelo assinante." : "Reativada pelo assinante.",
      source: "USER",
      actorUserId: auth.userId,
      occurredAt: now,
    });
    await recordAudit(
      tx,
      {
        action:
          event === "USER_CANCELED"
            ? "subscription.cancel_requested"
            : "subscription.reactivate_requested",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "Subscription",
        resourceId: subscriptionId,
      },
      meta,
    );
  });
}

export interface StartCheckoutInput {
  planId: string;
  method: "PIX" | "CARD";
  cardToken?: string | undefined;
}

/**
 * Inicia a assinatura: cria a assinatura PENDING_PAYMENT com o preço vigente e a primeira
 * cobrança. Só fica ACTIVE quando o provedor confirmar (resposta, aviso ou consulta).
 * Repetir com a mesma chave de idempotência (camada HTTP) devolve a mesma resposta.
 */
export async function startCheckout(
  deps: SubscriptionDeps,
  auth: AuthContext,
  input: StartCheckoutInput,
  meta: RequestMeta,
): Promise<SubscriptionDetail> {
  const { plan, price } = await loadPlanForCheckout(deps.prisma, input.planId);
  if (plan.creator.userId === auth.userId) throw new DomainError(422, "subscription_self");
  if (!isSellable(plan)) throw new DomainError(409, "plan_unavailable");
  if (input.method === "CARD") await assertCardCheckoutAllowed(deps.prisma, auth.userId);

  let subscription: SubscriptionModel;
  try {
    subscription = await deps.prisma.$transaction(async (tx) => {
      const created = await tx.subscription.create({
        data: {
          subscriberUserId: auth.userId,
          creatorId: plan.creator.id,
          planId: plan.id,
          planPriceId: price.id,
          amountCents: price.amountCents,
          interval: price.interval,
          method: input.method,
          // Cartão: a referência reutilizável do provedor fica para as renovações.
          providerPaymentToken: input.method === "CARD" ? (input.cardToken ?? null) : null,
          isTest: deps.provider.sandbox,
        },
      });
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: created.id,
          fromStatus: null,
          toStatus: "PENDING_PAYMENT",
          reason: "Checkout iniciado.",
          source: "USER",
          actorUserId: auth.userId,
          occurredAt: created.createdAt,
        },
      });
      await recordAudit(
        tx,
        {
          action: "subscription.created",
          actorType: "USER",
          actorUserId: auth.userId,
          resourceType: "Subscription",
          resourceId: created.id,
          after: { planId: plan.id, amountCents: price.amountCents, method: input.method },
        },
        meta,
      );
      return created;
    });
  } catch (error) {
    // Índice parcial: já existe assinatura em aberto com este criador (inclusive em paralelo).
    if (isUniqueViolation(error)) throw new DomainError(409, "subscription_exists");
    throw error;
  }

  await createCharge(deps, {
    payerUserId: auth.userId,
    creatorId: plan.creator.id,
    subscriptionId: subscription.id,
    amountCents: subscription.amountCents,
    method: input.method,
    ...(input.cardToken ? { cardToken: input.cardToken } : {}),
    description: `Assinatura ${plan.name} (@${plan.creator.handle})`,
    idempotencyKey: `subscription:${subscription.id}:first`,
  });
  return getOwnSubscription(deps, auth, subscription.id);
}

// --- Prazo da primeira cobrança ------------------------------------------------------------

/**
 * Assinaturas aguardando a primeira cobrança além do prazo (`firstPaymentExpiryHours`).
 * O estado vem do provedor: primeiro consulta; se ainda pendente, cancela a cobrança lá e
 * aplica a resposta (cancelada → assinatura EXPIRED; paga no meio do caminho → ACTIVE).
 * Idempotente: rodar duas vezes não muda nada a mais.
 */
export async function expireStalePendingSubscriptions(
  deps: SubscriptionDeps,
  now = new Date(),
): Promise<number> {
  const finance = await getFinanceParameters(deps.prisma);
  const cutoff = new Date(now.getTime() - finance.firstPaymentExpiryHours * 3_600_000);
  const stale = await deps.prisma.subscription.findMany({
    where: { status: "PENDING_PAYMENT", createdAt: { lt: cutoff } },
    select: {
      id: true,
      payments: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
    },
    take: 100,
  });
  let handled = 0;
  for (const subscription of stale) {
    const payment = subscription.payments[0];
    if (payment?.status === "PENDING" && payment.providerChargeId) {
      const synced = await syncPaymentFromProvider(deps, payment.id);
      if (synced.kind === "applied" && synced.to !== "PENDING") {
        handled += 1;
        continue;
      }
      const charge = await deps.provider.cancelCharge(payment.providerChargeId);
      await deps.prisma.$transaction((tx) =>
        applyChargeUpdate(tx, {
          provider: deps.provider.name,
          charge,
          occurredAt: charge.updatedAt,
          source: "provider_query",
        }),
      );
      handled += 1;
      continue;
    }
    // Cobrança que nunca chegou ao provedor (falha no meio da criação) ou já encerrada:
    // nada a cobrar lá; a assinatura termina aqui.
    await deps.prisma.$transaction(async (tx) => {
      const current = await tx.subscription.findUniqueOrThrow({
        where: { id: subscription.id },
        select: { status: true },
      });
      if (current.status !== "PENDING_PAYMENT") return;
      if (payment?.status === "PENDING") {
        const canceled = await tx.payment.update({
          where: { id: payment.id },
          data: { status: "CANCELED", lastEventAt: now },
        });
        await onSubscriptionPaymentChanged(tx, canceled, "CANCELED", now);
      } else {
        await onSubscriptionPaymentChanged(
          tx,
          { id: payment?.id ?? subscription.id, subscriptionId: subscription.id },
          "EXPIRED",
          now,
        );
      }
    });
    handled += 1;
  }
  return handled;
}
