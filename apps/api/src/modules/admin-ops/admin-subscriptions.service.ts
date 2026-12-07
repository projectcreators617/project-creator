import type {
  AdminSubscription,
  AdminSubscriptionDetail,
  AdminSubscriptionsQuery,
  AdminSubscriptionsResponse,
} from "@pc/contracts";
import type { Prisma } from "@pc/db";
import type { Db } from "../../shared/db.js";
import { NotFoundError } from "../../shared/errors.js";

const PAGE_SIZE = 30;

const include = {
  subscriber: { select: { displayName: true, email: true } },
  creator: { select: { handle: true, publicName: true } },
  plan: { select: { name: true } },
} as const satisfies Prisma.SubscriptionInclude;

type Row = Prisma.SubscriptionGetPayload<{ include: typeof include }>;

function toItem(row: Row): AdminSubscription {
  return {
    id: row.id,
    status: row.status,
    subscriber: row.subscriber,
    creator: row.creator,
    planName: row.plan.name,
    amountCents: row.amountCents,
    currentPeriodEnd: row.currentPeriodEnd?.toISOString() ?? null,
    isTest: row.isTest,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Consulta de assinaturas (§4.4): toda a administração, só leitura. */
export async function listAdminSubscriptions(
  db: Db,
  query: AdminSubscriptionsQuery,
): Promise<AdminSubscriptionsResponse> {
  const q = query.q?.replace(/^@/, "").trim();
  const rows = await db.subscription.findMany({
    where: {
      ...(query.status ? { status: query.status } : {}),
      ...(q
        ? {
            OR: [
              { subscriber: { email: { contains: q, mode: "insensitive" } } },
              { subscriber: { displayName: { contains: q, mode: "insensitive" } } },
              { creator: { handle: { contains: q.toLowerCase() } } },
            ],
          }
        : {}),
    },
    include,
    orderBy: { id: "desc" },
    take: PAGE_SIZE + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, PAGE_SIZE);
  return {
    items: page.map(toItem),
    nextCursor: rows.length > PAGE_SIZE ? (page[page.length - 1]?.id ?? null) : null,
  };
}

export async function getAdminSubscription(db: Db, id: string): Promise<AdminSubscriptionDetail> {
  const row = await db.subscription.findUnique({
    where: { id },
    include: {
      ...include,
      events: { orderBy: { createdAt: "asc" } },
      payments: { orderBy: { createdAt: "desc" }, take: 50 },
    },
  });
  if (!row) throw new NotFoundError();
  return {
    ...toItem(row),
    events: row.events.map((event) => ({
      from: event.fromStatus,
      to: event.toStatus,
      reason: event.reason,
      source: event.source,
      occurredAt: event.occurredAt.toISOString(),
    })),
    payments: row.payments.map((payment) => ({
      id: payment.id,
      status: payment.status,
      method: payment.method,
      amountCents: payment.amountCents,
      createdAt: payment.createdAt.toISOString(),
    })),
  };
}
