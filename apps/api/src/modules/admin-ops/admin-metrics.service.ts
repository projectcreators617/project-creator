/**
 * Métricas da administração (§12, ADR 0032): definições únicas, globais ou de um criador.
 * Por padrão excluem dados de teste (§12); no ambiente de teste a tela pode incluí-los.
 */
import type { AdminMetrics, AdminMetricsQuery } from "@pc/contracts";
import type { Prisma } from "@pc/db";
import type { Db } from "../../shared/db.js";
import { NotFoundError } from "../../shared/errors.js";

const DAY_MS = 86_400_000;
const WITH_ACCESS = ["ACTIVE", "CANCELED_AT_PERIOD_END", "PAST_DUE"] as const;

/** Início do mês corrente no fuso de São Paulo (UTC-3, sem horário de verão desde 2019). */
function monthStartSaoPaulo(now: Date): Date {
  const local = new Date(now.getTime() - 3 * 3_600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1, 3));
}

export async function getAdminMetrics(
  db: Db,
  query: AdminMetricsQuery,
  now = new Date(),
): Promise<AdminMetrics> {
  const includeTest = query.includeTest === "true";
  const since = new Date(now.getTime() - query.days * DAY_MS);
  const monthStart = monthStartSaoPaulo(now);

  let creator: { id: string; handle: string; publicName: string } | null = null;
  if (query.creator) {
    creator = await db.creatorProfile.findUnique({
      where: { handle: query.creator.replace(/^@/, "").toLowerCase() },
      select: { id: true, handle: true, publicName: true },
    });
    if (!creator) throw new NotFoundError();
  }
  const scope = creator ? { creatorId: creator.id } : {};
  const subWhere: Prisma.SubscriptionWhereInput = {
    ...scope,
    ...(includeTest ? {} : { isTest: false }),
  };
  const payWhere: Prisma.PaymentWhereInput = {
    ...scope,
    ...(includeTest ? {} : { isTest: false }),
  };

  const [
    active,
    mrr,
    created,
    canceled,
    activeAtMonthStart,
    expiredThisMonth,
    revenue,
    reversed,
    payers,
    activeCreators,
    newUsers,
  ] = await Promise.all([
    db.subscription.count({ where: { ...subWhere, status: { in: [...WITH_ACCESS] } } }),
    db.subscription.aggregate({
      where: { ...subWhere, status: { in: [...WITH_ACCESS] } },
      _sum: { amountCents: true },
    }),
    db.subscription.count({ where: { ...subWhere, activatedAt: { gte: since } } }),
    db.subscription.count({ where: { ...subWhere, canceledAt: { gte: since } } }),
    db.subscription.count({
      where: {
        ...subWhere,
        activatedAt: { lt: monthStart },
        OR: [{ endedAt: null }, { endedAt: { gte: monthStart } }],
      },
    }),
    db.subscription.count({
      where: { ...subWhere, status: "EXPIRED", endedAt: { gte: monthStart } },
    }),
    db.revenueSplit.aggregate({
      where: { ...scope, transaction: { payment: { ...payWhere, confirmedAt: { gte: since } } } },
      _sum: { grossCents: true, commissionCents: true, creatorNetCents: true },
    }),
    // Receita da plataforma "menos estornos" (§12): comissão de reembolsos e contestações do período.
    db.revenueSplit.aggregate({
      where: {
        ...scope,
        transaction: {
          payment: {
            ...payWhere,
            OR: [{ refundedAt: { gte: since } }, { chargedBackAt: { gte: since } }],
          },
        },
      },
      _sum: { commissionCents: true },
    }),
    db.payment.findMany({
      where: { ...payWhere, confirmedAt: { gte: since } },
      distinct: ["payerUserId"],
      select: { payerUserId: true },
    }),
    creator ? Promise.resolve(null) : db.creatorProfile.count({ where: { status: "ACTIVE" } }),
    creator
      ? Promise.resolve(null)
      : db.user.count({
          where: {
            createdAt: { gte: since },
            deletedAt: null,
            ...(includeTest ? {} : { isDemo: false }),
          },
        }),
  ]);

  const gmv = revenue._sum.grossCents ?? 0;
  return {
    days: query.days,
    creator: creator ? { handle: creator.handle, publicName: creator.publicName } : null,
    includesTest: includeTest,
    activeSubscribers: active,
    newSubscriptions: created,
    cancellations: canceled,
    monthlyChurnBasisPoints:
      activeAtMonthStart > 0 ? Math.floor((expiredThisMonth * 10_000) / activeAtMonthStart) : null,
    mrrCents: mrr._sum.amountCents ?? 0,
    gmvCents: gmv,
    creatorNetCents: revenue._sum.creatorNetCents ?? 0,
    platformRevenueCents:
      (revenue._sum.commissionCents ?? 0) - (reversed._sum.commissionCents ?? 0),
    arpuCents: payers.length > 0 ? Math.floor(gmv / payers.length) : null,
    activeCreators,
    newUsers,
  };
}
