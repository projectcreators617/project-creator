/**
 * Denúncias (§15.3). Qualquer pessoa, inclusive visitante, denuncia perfil ou post e recebe
 * um protocolo. A fila e as ações de moderação são da Fase 4; aqui a denúncia é registrada,
 * priorizada (§15.2) e preservada.
 */
import { randomInt } from "node:crypto";
import {
  REPORT_PRIORITY,
  type AdminReportsResponse,
  type CreateReportRequest,
  type CreateReportResponse,
  type MyReportsResponse,
  type ReportStatus,
} from "@pc/contracts";
import { Prisma } from "@pc/db";
import type { Db, RequestMeta } from "../../shared/db.js";
import { NotFoundError } from "../../shared/errors.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { isUniqueViolation } from "../auth/auth.service.js";
import { visibleCreatorWhere } from "../creators/profile.service.js";
import { notify } from "../notifications/notifications.service.js";

const PROTOCOL_ATTEMPTS = 5;
const MY_REPORTS_MAX = 100;
const ADMIN_REPORTS_MAX = 200;

/** Protocolo legível e não sequencial (não revela o volume de denúncias). */
export function newProtocol(now = new Date()): string {
  const digits = String(randomInt(0, 100_000_000)).padStart(8, "0");
  return `DEN-${now.getUTCFullYear()}-${digits}`;
}

/** Alvo da denúncia: só o que qualquer visitante consegue ver (perfil aberto, post publicado). */
async function resolveTarget(
  db: Db,
  target: CreateReportRequest["target"],
): Promise<{ creatorId: string; postId: string | null }> {
  if (target.type === "PROFILE") {
    const creator = await db.creatorProfile.findFirst({
      where: { handle: target.handle.toLowerCase(), ...visibleCreatorWhere },
      select: { id: true },
    });
    if (!creator) throw new NotFoundError();
    return { creatorId: creator.id, postId: null };
  }
  const post = await db.post.findFirst({
    where: {
      id: target.postId,
      status: "PUBLISHED",
      deletedAt: null,
      creator: visibleCreatorWhere,
    },
    select: { id: true, creatorId: true },
  });
  if (!post) throw new NotFoundError();
  return { creatorId: post.creatorId, postId: post.id };
}

export async function createReport(
  deps: { prisma: Db },
  auth: AuthContext | null,
  input: CreateReportRequest,
  meta: RequestMeta,
): Promise<CreateReportResponse> {
  const target = await resolveTarget(deps.prisma, input.target);

  // A mesma pessoa denunciando o mesmo alvo ainda em aberto recebe o mesmo protocolo.
  if (auth) {
    const open = await deps.prisma.report.findFirst({
      where: {
        reporterUserId: auth.userId,
        creatorId: target.creatorId,
        postId: target.postId,
        status: { in: ["OPEN", "IN_REVIEW"] },
      },
      select: { protocol: true, createdAt: true },
    });
    if (open) return { protocol: open.protocol, createdAt: open.createdAt.toISOString() };
  }

  for (let attempt = 1; ; attempt++) {
    try {
      return await deps.prisma.$transaction(async (tx) => {
        const report = await tx.report.create({
          data: {
            protocol: newProtocol(),
            reporterUserId: auth?.userId ?? null,
            targetType: input.target.type,
            creatorId: target.creatorId,
            postId: target.postId,
            category: input.category,
            priority: REPORT_PRIORITY[input.category],
            description: input.description,
          },
        });
        // A auditoria guarda quem denunciou (usuário ou IP do visitante) para a moderação.
        await recordAudit(
          tx,
          {
            action: "report.created",
            actorType: "USER",
            actorUserId: auth?.userId ?? null,
            resourceType: "Report",
            resourceId: report.id,
            after: {
              protocol: report.protocol,
              category: report.category,
              targetType: report.targetType,
            },
          },
          meta,
        );
        if (auth) {
          await notify(tx, {
            userId: auth.userId,
            type: "REPORT_RECEIVED",
            title: "Denúncia recebida",
            body: `Protocolo ${report.protocol}. Nossa equipe vai analisar; você acompanha a situação em Minhas denúncias.`,
            link: "/conta/denuncias",
          });
        }
        return { protocol: report.protocol, createdAt: report.createdAt.toISOString() };
      });
    } catch (error) {
      // Protocolo repetido (raro): sorteia outro.
      if (!isUniqueViolation(error) || attempt >= PROTOCOL_ATTEMPTS) throw error;
    }
  }
}

const targetInclude = {
  creator: { select: { handle: true, publicName: true, _count: { select: { warnings: true } } } },
  post: { select: { id: true, title: true } },
} satisfies Prisma.ReportInclude;

export async function listMyReports(db: Db, userId: string): Promise<MyReportsResponse> {
  const rows = await db.report.findMany({
    where: { reporterUserId: userId },
    orderBy: { createdAt: "desc" },
    take: MY_REPORTS_MAX,
    include: targetInclude,
  });
  return {
    reports: rows.map((row) => ({
      protocol: row.protocol,
      targetType: row.targetType,
      creator: { handle: row.creator.handle, publicName: row.creator.publicName },
      post: row.post,
      category: row.category,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

/** Fila para a equipe: mais urgente primeiro e, na mesma prioridade, a mais antiga. */
export async function listReportsForReview(
  db: Db,
  status: ReportStatus,
): Promise<AdminReportsResponse> {
  const rows = await db.report.findMany({
    where: { status },
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
    take: ADMIN_REPORTS_MAX,
    include: {
      ...targetInclude,
      // Nomes de quem aparece no post: só a moderação vê (nunca o denunciante).
      post: {
        select: {
          id: true,
          title: true,
          people: true,
          participants: {
            select: { consent: { select: { participantName: true, revokedAt: true } } },
          },
        },
      },
      resolvedBy: { select: { displayName: true } },
    },
  });
  return {
    reports: rows.map((row) => ({
      id: row.id,
      protocol: row.protocol,
      targetType: row.targetType,
      creator: { handle: row.creator.handle, publicName: row.creator.publicName },
      post: row.post ? { id: row.post.id, title: row.post.title } : null,
      category: row.category,
      priority: row.priority,
      status: row.status,
      description: row.description,
      reporterKind: row.reporterUserId ? "USER" : "VISITOR",
      createdAt: row.createdAt.toISOString(),
      creatorWarnings: row.creator._count.warnings,
      postPeople: row.post
        ? {
            people: row.post.people,
            participants: row.post.participants.map(({ consent }) => ({
              name: consent.participantName,
              revoked: consent.revokedAt !== null,
            })),
          }
        : null,
      decision:
        row.resolution && row.resolvedAt
          ? {
              action: row.resolution,
              note: row.resolutionNote ?? "",
              decidedBy: row.resolvedBy?.displayName ?? null,
              decidedAt: row.resolvedAt.toISOString(),
            }
          : null,
    })),
  };
}
