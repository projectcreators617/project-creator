import {
  ADMIN_USERS_MESSAGES,
  adminPermissionsFor,
  type AdminUserDetail,
  type AdminUserStatusInput,
  type AdminUserSummary,
  type AdminUsersQuery,
  type AdminUsersResponse,
  type UserStatus,
} from "@pc/contracts";
import type { Prisma } from "@pc/db";
import type { RequestMeta } from "../../shared/db.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../shared/errors.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import {
  endCreatorSubscriptions,
  type SubscriptionDeps,
} from "../subscriptions/subscriptions.service.js";

const PAGE_SIZE = 30;
const STATUS_ACTION = "admin.user.status.updated";
const OPEN_STATUSES = ["ACTIVE", "PAST_DUE", "CANCELED_AT_PERIOD_END"] as const;

const summarySelect = {
  id: true,
  displayName: true,
  email: true,
  role: true,
  adminRoles: true,
  status: true,
  createdAt: true,
  creatorProfile: { select: { id: true, handle: true, status: true } },
} as const satisfies Prisma.UserSelect;

type SummaryRow = Prisma.UserGetPayload<{ select: typeof summarySelect }>;

function toSummary(row: SummaryRow): AdminUserSummary {
  return {
    id: row.id,
    displayName: row.displayName,
    email: row.email,
    role: row.role,
    adminRoles: row.adminRoles,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    creator: row.creatorProfile
      ? { handle: row.creatorProfile.handle, status: row.creatorProfile.status }
      : null,
  };
}

/** Busca por nome, e-mail ou @ (§4.4). Contas apagadas não aparecem. */
export async function listAdminUsers(
  deps: Pick<SubscriptionDeps, "prisma">,
  query: AdminUsersQuery,
): Promise<AdminUsersResponse> {
  const q = query.q?.replace(/^@/, "").trim();
  const where: Prisma.UserWhereInput = {
    deletedAt: null,
    ...(query.status ? { status: query.status } : {}),
    ...(query.creatorsOnly === "true" ? { creatorProfile: { isNot: null } } : {}),
    ...(q
      ? {
          OR: [
            { displayName: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { creatorProfile: { handle: { contains: q.toLowerCase() } } },
          ],
        }
      : {}),
  };
  const rows = await deps.prisma.user.findMany({
    where,
    select: summarySelect,
    orderBy: { id: "desc" },
    take: PAGE_SIZE + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, PAGE_SIZE);
  return {
    items: page.map(toSummary),
    nextCursor: rows.length > PAGE_SIZE ? (page[page.length - 1]?.id ?? null) : null,
  };
}

export async function getAdminUser(
  deps: Pick<SubscriptionDeps, "prisma">,
  userId: string,
): Promise<AdminUserDetail> {
  const db = deps.prisma;
  const row = await db.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: {
      ...summarySelect,
      emailVerifiedAt: true,
      twoFactorSecret: { select: { confirmedAt: true } },
      creatorProfile: {
        select: { id: true, handle: true, publicName: true, status: true, kycApprovedAt: true },
      },
    },
  });
  if (!row) throw new NotFoundError();
  const [openSubscriptions, activeSubscribers, audits] = await Promise.all([
    db.subscription.count({
      where: { subscriberUserId: row.id, status: { in: [...OPEN_STATUSES] } },
    }),
    row.creatorProfile
      ? db.subscription.count({
          where: { creatorId: row.creatorProfile.id, status: { in: [...OPEN_STATUSES] } },
        })
      : Promise.resolve(0),
    db.auditLog.findMany({
      where: { action: STATUS_ACTION, resourceType: "User", resourceId: row.id },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { actor: { select: { displayName: true } } },
    }),
  ]);
  const summary = toSummary(row);
  return {
    ...summary,
    emailVerified: row.emailVerifiedAt !== null,
    twoFactorEnabled: Boolean(row.twoFactorSecret?.confirmedAt),
    openSubscriptions,
    creator: row.creatorProfile
      ? {
          handle: row.creatorProfile.handle,
          publicName: row.creatorProfile.publicName,
          status: row.creatorProfile.status,
          kycApproved: row.creatorProfile.kycApprovedAt !== null,
          activeSubscribers,
        }
      : null,
    history: audits.map((audit) => {
      const before = (audit.before ?? {}) as { status?: UserStatus };
      const after = (audit.after ?? {}) as { status?: UserStatus; reason?: string };
      return {
        at: audit.createdAt.toISOString(),
        actorName: audit.actor?.displayName ?? null,
        from: before.status ?? "ACTIVE",
        to: after.status ?? "ACTIVE",
        reason: after.reason ?? "",
      };
    }),
  };
}

/**
 * Suspende, bane ou reativa uma conta (§4.4, ADR 0029). Suspender ou banir encerra as
 * sessões; se a conta é de criador, o perfil fica suspenso e vale a D53 (sem novas
 * assinaturas nem renovações, acesso até o fim do período pago). Reativar devolve o perfil.
 * Conta da equipe só o super administrador altera; banimento só o super administrador desfaz.
 */
export async function setAdminUserStatus(
  deps: SubscriptionDeps,
  auth: AuthContext,
  userId: string,
  input: AdminUserStatusInput,
  meta: RequestMeta,
  now = new Date(),
): Promise<AdminUserDetail> {
  const isSuper = adminPermissionsFor(auth.user.role, auth.user.adminRoles).includes(
    "staff.manage",
  );
  const result = await deps.prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId}::uuid FOR UPDATE`;
    const target = await tx.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: {
        id: true,
        role: true,
        status: true,
        creatorProfile: { select: { id: true, status: true, kycApprovedAt: true } },
      },
    });
    if (!target) throw new NotFoundError();
    if (target.id === auth.userId) throw new ConflictError(ADMIN_USERS_MESSAGES.self);
    if (target.role === "SUPER_ADMIN") throw new ConflictError(ADMIN_USERS_MESSAGES.superAdmin);
    if (target.role === "ADMIN" && !isSuper) throw new ForbiddenError();
    if (target.status === "BANNED" && !isSuper) throw new ForbiddenError();
    if (target.status === input.status) throw new ConflictError(ADMIN_USERS_MESSAGES.unchanged);

    const blocking = input.status !== "ACTIVE";
    await tx.user.update({ where: { id: target.id }, data: { status: input.status } });
    if (blocking) {
      await tx.session.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: now, revokedReason: "admin_status_change" },
      });
    }

    const creator = target.creatorProfile;
    let creatorStatus = creator?.status ?? null;
    if (creator && blocking && (creator.status === "ONBOARDING" || creator.status === "ACTIVE")) {
      creatorStatus = "SUSPENDED";
    } else if (creator && !blocking && creator.status === "SUSPENDED") {
      creatorStatus = creator.kycApprovedAt ? "ACTIVE" : "ONBOARDING";
    }
    if (creator && creatorStatus && creatorStatus !== creator.status) {
      await tx.creatorProfile.update({
        where: { id: creator.id },
        data: { status: creatorStatus },
      });
    }

    await recordAudit(
      tx,
      {
        action: STATUS_ACTION,
        actorType: "ADMIN",
        actorUserId: auth.userId,
        resourceType: "User",
        resourceId: target.id,
        before: { status: target.status, creatorStatus: creator?.status ?? null },
        after: { status: input.status, creatorStatus, reason: input.reason },
      },
      meta,
    );
    return { creatorId: creator && creatorStatus === "SUSPENDED" ? creator.id : null };
  });

  // D53: fora da transação da conta, uma assinatura por vez (cada uma trava a própria linha).
  if (result.creatorId) {
    await endCreatorSubscriptions(deps, result.creatorId, auth.userId, input.reason, now);
  }
  return getAdminUser(deps, userId);
}
