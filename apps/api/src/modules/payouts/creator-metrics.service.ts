/**
 * Visão geral e extrato do criador (§4.2). Só dados do próprio criador e nunca dados do
 * assinante (e-mail, documento, pagamento). Valores do ledger (`RevenueSplit`) gravados na
 * confirmação: bruto, taxa real do provedor, comissão vigente e líquido.
 */
import type { CreatorMetrics, StatementEntry, StatementResponse } from "@pc/contracts";
import type { Db } from "../../shared/db.js";
import { ForbiddenError } from "../../shared/errors.js";
import type { AuthContext } from "../auth/auth.plugin.js";

const DAY_MS = 86_400_000;
const WITH_ACCESS = ["ACTIVE", "CANCELED_AT_PERIOD_END", "PAST_DUE"] as const;
const RECEIVED = ["CONFIRMED", "REFUNDED", "CHARGED_BACK"] as const;
const STATEMENT_PAGE = 30;

async function creatorIdOf(db: Db, userId: string): Promise<string> {
  const creator = await db.creatorProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!creator) throw new ForbiddenError();
  return creator.id;
}

export async function getCreatorMetrics(
  db: Db,
  auth: AuthContext,
  days: number,
  now = new Date(),
): Promise<CreatorMetrics> {
  const creatorId = await creatorIdOf(db, auth.userId);
  const since = new Date(now.getTime() - days * DAY_MS);
  const [active, created, canceled, revenue, returned, posts, growth, test] = await Promise.all([
    db.subscription.count({ where: { creatorId, status: { in: [...WITH_ACCESS] } } }),
    db.subscription.count({ where: { creatorId, activatedAt: { gte: since } } }),
    db.subscription.count({ where: { creatorId, canceledAt: { gte: since } } }),
    db.revenueSplit.aggregate({
      where: { creatorId, transaction: { payment: { confirmedAt: { gte: since } } } },
      _sum: {
        grossCents: true,
        providerFeeCents: true,
        commissionCents: true,
        creatorNetCents: true,
      },
    }),
    db.payment.aggregate({
      where: {
        creatorId,
        OR: [{ refundedAt: { gte: since } }, { chargedBackAt: { gte: since } }],
      },
      _sum: { amountCents: true },
    }),
    db.post.count({ where: { creatorId, status: "PUBLISHED", publishedAt: { gte: since } } }),
    db.$queryRaw<{ month: string; subscribers: number }[]>`
      SELECT to_char(date_trunc('month', "activatedAt" AT TIME ZONE 'America/Sao_Paulo'), 'YYYY-MM') AS "month",
        count(*)::int AS "subscribers"
      FROM "Subscription"
      WHERE "creatorId" = ${creatorId}::uuid
        AND "activatedAt" >= date_trunc('month', (${now}::timestamptz AT TIME ZONE 'America/Sao_Paulo')) - interval '5 months'
      GROUP BY 1`,
    db.payment.count({ where: { creatorId, isTest: true } }),
  ]);
  // Seis meses, inclusive os sem assinatura nova (o gráfico não pula meses).
  const byMonth = new Map(growth.map((row) => [row.month, row.subscribers]));
  const months: { month: string; subscribers: number }[] = [];
  const local = new Date(now.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  for (let back = 5; back >= 0; back -= 1) {
    const date = new Date(local.getFullYear(), local.getMonth() - back, 1);
    const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    months.push({ month, subscribers: byMonth.get(month) ?? 0 });
  }
  return {
    days,
    activeSubscribers: active,
    newSubscribers: created,
    canceledSubscribers: canceled,
    grossCents: revenue._sum.grossCents ?? 0,
    feesCents: revenue._sum.providerFeeCents ?? 0,
    commissionCents: revenue._sum.commissionCents ?? 0,
    netCents: revenue._sum.creatorNetCents ?? 0,
    returnedCents: returned._sum.amountCents ?? 0,
    publishedPosts: posts,
    growth: months,
    includesTest: test > 0,
  };
}

export async function getCreatorStatement(
  db: Db,
  auth: AuthContext,
  cursor: string | undefined,
): Promise<StatementResponse> {
  const creatorId = await creatorIdOf(db, auth.userId);
  const rows = await db.payment.findMany({
    where: { creatorId, status: { in: [...RECEIVED] }, confirmedAt: { not: null } },
    orderBy: [{ confirmedAt: "desc" }, { id: "desc" }],
    take: STATEMENT_PAGE + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true,
      confirmedAt: true,
      method: true,
      status: true,
      isTest: true,
      balanceReleasedAt: true,
      subscription: { select: { plan: { select: { name: true } } } },
      ledgerTransaction: { select: { revenueSplit: true } },
    },
  });
  const page = rows.slice(0, STATEMENT_PAGE);
  const entries: StatementEntry[] = [];
  for (const row of page) {
    const split = row.ledgerTransaction?.revenueSplit;
    if (!split || !row.confirmedAt) continue;
    entries.push({
      paymentId: row.id,
      confirmedAt: row.confirmedAt.toISOString(),
      planName: row.subscription?.plan.name ?? null,
      method: row.method,
      status: row.status as StatementEntry["status"],
      grossCents: split.grossCents,
      feeCents: split.providerFeeCents,
      commissionBasisPoints: split.commissionBasisPoints,
      commissionCents: split.commissionCents,
      netCents: split.creatorNetCents,
      released: row.balanceReleasedAt !== null,
      isTest: row.isTest,
    });
  }
  return {
    entries,
    nextCursor: rows.length > STATEMENT_PAGE ? (page[page.length - 1]?.id ?? null) : null,
  };
}
