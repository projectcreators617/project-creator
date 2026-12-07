/** Auditoria somente leitura (§4.4, ADR 0032): mais recentes primeiro, 50 por página. */
import type { AuditQuery, AuditResponse } from "@pc/contracts";
import type { Prisma } from "@pc/db";
import type { Db } from "../../shared/db.js";

const PAGE_SIZE = 50;

export async function listAudit(db: Db, query: AuditQuery): Promise<AuditResponse> {
  const where: Prisma.AuditLogWhereInput = {
    ...(query.action ? { action: { startsWith: query.action } } : {}),
    ...(query.resourceId ? { resourceId: query.resourceId } : {}),
    ...(query.actorEmail
      ? { actor: { email: { equals: query.actorEmail, mode: "insensitive" } } }
      : {}),
  };
  const rows = await db.auditLog.findMany({
    where,
    include: { actor: { select: { displayName: true, email: true } } },
    orderBy: { id: "desc" },
    take: PAGE_SIZE + 1,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
  });
  const page = rows.slice(0, PAGE_SIZE);
  return {
    items: page.map((row) => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      action: row.action,
      actorType: row.actorType,
      actor: row.actor,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      before: row.before ?? null,
      after: row.after ?? null,
      ipAddress: row.ipAddress,
      userAgent: row.userAgent,
    })),
    nextCursor: rows.length > PAGE_SIZE ? (page[page.length - 1]?.id ?? null) : null,
  };
}
