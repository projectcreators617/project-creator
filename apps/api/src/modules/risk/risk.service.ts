/**
 * Antifraude básico (§10.4). Bloqueia novas tentativas de cartão de quem acumulou recusas e
 * gera alertas para a administração, na mesma fila das divergências da conciliação (uma por
 * chave e período: rodar de novo não duplica). Limites em `risk.parameters`.
 */
import type { Db } from "../../shared/db.js";
import { ConflictError } from "../../shared/errors.js";
import { openIssue } from "../reconciliation/reconciliation-issues.js";
import { getRiskParameters } from "../settings/settings.service.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export const CHECKOUT_BLOCKED_MESSAGE =
  "Muitos cartões recusados na última hora. Por segurança, tente de novo mais tarde ou pague com Pix.";

/** Checkout com cartão: recusa se o usuário já teve recusas demais na última hora (teste de cartões). */
export async function assertCardCheckoutAllowed(db: Db, userId: string, now = new Date()) {
  const risk = await getRiskParameters(db);
  const declines = await db.payment.count({
    where: {
      payerUserId: userId,
      method: "CARD",
      status: "FAILED",
      failedAt: { gte: new Date(now.getTime() - HOUR_MS) },
    },
  });
  if (declines >= risk.checkoutDeclinesPerHour) throw new ConflictError(CHECKOUT_BLOCKED_MESSAGE);
}

const day = (date: Date) => date.toISOString().slice(0, 10);

/** Job: procura os padrões suspeitos de §10.4. Devolve quantos alertas novos abriu. */
export async function runRiskScan(db: Db, now = new Date()): Promise<number> {
  const risk = await getRiskParameters(db);
  const dayAgo = new Date(now.getTime() - DAY_MS);
  let opened = 0;

  const declines = await db.payment.groupBy({
    by: ["payerUserId"],
    where: { method: "CARD", status: "FAILED", failedAt: { gte: dayAgo } },
    _count: { _all: true },
  });
  for (const row of declines) {
    if (row._count._all < risk.alertCardDeclinesPerDay) continue;
    const created = await openIssue(db, {
      kind: "CARD_DECLINES",
      dedupeKey: `declines:${row.payerUserId}:${day(now)}`,
      details: { userId: row.payerUserId, declines: row._count._all },
    });
    if (created) opened += 1;
  }

  const newAccountSince = new Date(now.getTime() - risk.newAccountDays * DAY_MS);
  const bursts = await db.$queryRaw<{ creatorId: string; subscriptions: number }[]>`
    SELECT s."creatorId", count(*)::int AS "subscriptions"
    FROM "Subscription" s JOIN "User" u ON u."id" = s."subscriberUserId"
    WHERE s."createdAt" >= ${dayAgo} AND u."createdAt" >= ${newAccountSince}
    GROUP BY s."creatorId"
    HAVING count(*) >= ${risk.alertNewAccountSubscriptionsPerDay}`;
  for (const row of bursts) {
    const created = await openIssue(db, {
      kind: "NEW_ACCOUNT_SUBSCRIPTIONS",
      dedupeKey: `new-accounts:${row.creatorId}:${day(now)}`,
      details: { creatorId: row.creatorId, subscriptions: row.subscriptions },
    });
    if (created) opened += 1;
  }

  const since = new Date(now.getTime() - 90 * DAY_MS);
  const rates = await db.$queryRaw<{ creatorId: string; chargebacks: number; confirmed: number }[]>`
    SELECT p."creatorId",
      count(*) FILTER (WHERE p."status"::text = 'CHARGED_BACK')::int AS "chargebacks",
      count(*)::int AS "confirmed"
    FROM "Payment" p
    WHERE p."confirmedAt" >= ${since}
    GROUP BY p."creatorId"
    HAVING count(*) FILTER (WHERE p."status"::text = 'CHARGED_BACK') >= ${risk.alertChargebackMinCount}`;
  for (const row of rates) {
    if (row.chargebacks * 10_000 < row.confirmed * risk.alertChargebackRateBasisPoints) continue;
    const created = await openIssue(db, {
      kind: "CHARGEBACK_RATE",
      dedupeKey: `chargeback-rate:${row.creatorId}:${day(now).slice(0, 7)}`,
      details: { creatorId: row.creatorId, chargebacks: row.chargebacks, confirmed: row.confirmed },
    });
    if (created) opened += 1;
  }
  return opened;
}
