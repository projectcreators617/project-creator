import type { Prisma } from "@pc/db";
import type { Db, RequestMeta } from "../../shared/db.js";

/**
 * Registro de auditoria (somente inserção — PRODUCT_SPEC §13).
 * NUNCA passar dados sensíveis em before/after (senha, token, e-mail completo, CPF).
 */
export interface AuditEntry {
  action: string;
  actorType: "USER" | "ADMIN" | "SYSTEM";
  actorUserId?: string | null;
  resourceType?: string;
  resourceId?: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
}

export async function recordAudit(db: Db, entry: AuditEntry, meta?: RequestMeta): Promise<void> {
  await db.auditLog.create({
    data: {
      action: entry.action,
      actorType: entry.actorType,
      actorUserId: entry.actorUserId ?? null,
      resourceType: entry.resourceType ?? null,
      resourceId: entry.resourceId ?? null,
      ...(entry.before === undefined ? {} : { before: entry.before }),
      ...(entry.after === undefined ? {} : { after: entry.after }),
      ipAddress: meta?.ipAddress ?? null,
      userAgent: meta?.userAgent ?? null,
      requestId: meta?.requestId ?? null,
    },
  });
}
