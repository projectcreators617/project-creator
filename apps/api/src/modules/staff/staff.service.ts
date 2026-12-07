import {
  STAFF_MESSAGES,
  type StaffListResponse,
  type StaffMember,
  type StaffUpdateInput,
} from "@pc/contracts";
import type { PrismaClient } from "@pc/db";
import type { Db, RequestMeta } from "../../shared/db.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.plugin.js";

const ROLE_ORDER = ["SUPPORT", "MODERATOR", "FINANCE"] as const;

const staffSelect = {
  id: true,
  displayName: true,
  email: true,
  role: true,
  adminRoles: true,
  twoFactorSecret: { select: { confirmedAt: true } },
} as const;

type StaffRow = {
  id: string;
  displayName: string;
  email: string;
  role: StaffMember["role"];
  adminRoles: StaffMember["adminRoles"];
  twoFactorSecret: { confirmedAt: Date | null } | null;
};

function toMember(row: StaffRow): StaffMember {
  return {
    id: row.id,
    displayName: row.displayName,
    email: row.email,
    role: row.role,
    adminRoles: ROLE_ORDER.filter((role) => row.adminRoles.includes(role)),
    twoFactorEnabled: Boolean(row.twoFactorSecret?.confirmedAt),
  };
}

/** Equipe administrativa (§4.4): ADMIN e SUPER_ADMIN ativos. */
export async function listStaff(db: Db): Promise<StaffListResponse> {
  const rows = await db.user.findMany({
    where: { role: { in: ["ADMIN", "SUPER_ADMIN"] }, deletedAt: null },
    select: staffSelect,
    orderBy: [{ role: "desc" }, { displayName: "asc" }],
  });
  return { items: rows.map(toMember) };
}

/**
 * Define os papéis administrativos de uma conta (ADR 0028). Com papéis, a conta vira ADMIN;
 * sem papéis, volta a ser USER. Ninguém altera os próprios papéis nem os de um SUPER_ADMIN, e
 * conta de criador não entra na equipe. Sempre auditado com o motivo.
 */
export async function updateStaff(
  db: PrismaClient,
  auth: AuthContext,
  input: StaffUpdateInput,
  meta: RequestMeta,
): Promise<StaffMember> {
  return db.$transaction(async (tx) => {
    const target = await tx.user.findFirst({
      where: { email: input.email, deletedAt: null, status: "ACTIVE" },
      select: staffSelect,
    });
    if (!target) throw new NotFoundError(STAFF_MESSAGES.notFound);
    if (target.id === auth.userId) throw new ConflictError(STAFF_MESSAGES.self);
    if (target.role === "SUPER_ADMIN") throw new ConflictError(STAFF_MESSAGES.superAdmin);
    if (target.role === "CREATOR") throw new ConflictError(STAFF_MESSAGES.creator);

    const adminRoles = ROLE_ORDER.filter((role) => input.adminRoles.includes(role));
    const role = adminRoles.length > 0 ? "ADMIN" : "USER";
    const before = toMember(target);
    if (
      before.role === role &&
      before.adminRoles.length === adminRoles.length &&
      before.adminRoles.every((r, i) => r === adminRoles[i])
    ) {
      throw new ConflictError(STAFF_MESSAGES.unchanged);
    }

    const updated = await tx.user.update({
      where: { id: target.id },
      data: { role, adminRoles },
      select: staffSelect,
    });
    await recordAudit(
      tx,
      {
        action: "admin.staff.updated",
        actorType: "ADMIN",
        actorUserId: auth.userId,
        resourceType: "User",
        resourceId: target.id,
        before: { role: before.role, adminRoles: before.adminRoles },
        after: { role, adminRoles, reason: input.reason },
      },
      meta,
    );
    return toMember(updated);
  });
}
