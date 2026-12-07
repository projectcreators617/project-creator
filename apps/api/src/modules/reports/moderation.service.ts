/**
 * Decisão da moderação sobre uma denúncia (§15.2, ADR 0030): descartar, retirar o post (com
 * ou sem advertência) ou advertir o criador. Sempre com motivo, responsável, auditoria e aviso
 * ao afetado; quem denunciou com conta recebe o resultado sem os detalhes internos.
 */
import {
  MODERATION_MESSAGES,
  type ReportDecisionInput,
  type ReportDecisionResponse,
} from "@pc/contracts";
import type { PrismaClient } from "@pc/db";
import type { RequestMeta } from "../../shared/db.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { notify } from "../notifications/notifications.service.js";
import { getModerationParameters } from "../settings/settings.service.js";

const REPORTER_RESULT = {
  DISMISS: "Analisamos e não encontramos violação das regras.",
  REMOVE_POST: "Analisamos e o conteúdo foi retirado do ar.",
  WARN: "Analisamos e o criador recebeu uma advertência.",
} as const;

export async function decideReport(
  db: PrismaClient,
  auth: AuthContext,
  reportId: string,
  input: ReportDecisionInput,
  meta: RequestMeta,
  now = new Date(),
): Promise<ReportDecisionResponse> {
  const params = await getModerationParameters(db);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Report" WHERE "id" = ${reportId}::uuid FOR UPDATE`;
    const report = await tx.report.findUnique({
      where: { id: reportId },
      include: {
        creator: { select: { id: true, userId: true, handle: true } },
        post: { select: { id: true, status: true, title: true } },
      },
    });
    if (!report) throw new NotFoundError();
    if (report.status === "RESOLVED" || report.status === "DISMISSED") {
      throw new ConflictError(MODERATION_MESSAGES.alreadyDecided);
    }

    const removing = input.action === "REMOVE_POST";
    const warning = input.action === "WARN" || (removing && input.warn);
    if (removing) {
      if (!report.post) throw new ConflictError(MODERATION_MESSAGES.noPost);
      if (report.post.status !== "PUBLISHED") throw new ConflictError(MODERATION_MESSAGES.postGone);
      await tx.post.update({
        where: { id: report.post.id },
        data: { status: "REMOVED_BY_MODERATION" },
      });
    }

    const status = input.action === "DISMISS" ? "DISMISSED" : "RESOLVED";
    const decision = {
      status,
      resolution: input.action,
      resolutionNote: input.note,
      resolvedByUserId: auth.userId,
      resolvedAt: now,
    } as const;
    await tx.report.update({ where: { id: report.id }, data: decision });

    // Retirado o post, as outras denúncias abertas dele perdem o objeto: resolvidas juntas.
    let others: { id: string; reporterUserId: string | null; protocol: string }[] = [];
    if (removing && report.post) {
      others = await tx.report.findMany({
        where: {
          postId: report.post.id,
          id: { not: report.id },
          status: { in: ["OPEN", "IN_REVIEW"] },
        },
        select: { id: true, reporterUserId: true, protocol: true },
      });
      if (others.length > 0) {
        await tx.report.updateMany({
          where: { id: { in: others.map((other) => other.id) } },
          data: decision,
        });
      }
    }

    if (warning) {
      await tx.creatorWarning.create({
        data: {
          creatorId: report.creator.id,
          reportId: report.id,
          reason: input.note,
          createdByUserId: auth.userId,
        },
      });
    }
    const creatorWarnings = await tx.creatorWarning.count({
      where: { creatorId: report.creator.id },
    });

    // Aviso ao afetado (§15.2), com o motivo.
    if (removing) {
      await notify(tx, {
        userId: report.creator.userId,
        type: "MODERATION_POST_REMOVED",
        title: "Post retirado pela moderação",
        body: `${report.post?.title ? `"${report.post.title}"` : "Um post seu"} foi retirado do ar. Motivo: ${input.note}`,
        link: "/criador/moderacao",
      });
    }
    if (warning) {
      await notify(tx, {
        userId: report.creator.userId,
        type: "MODERATION_WARNING",
        title: "Você recebeu uma advertência",
        body: `Motivo: ${input.note} Advertências acumuladas podem levar à suspensão da conta.`,
        link: "/criador",
      });
    }
    for (const reported of [report, ...others]) {
      if (!reported.reporterUserId) continue;
      await notify(tx, {
        userId: reported.reporterUserId,
        type: "REPORT_DECIDED",
        title: "Sua denúncia foi analisada",
        body: `Protocolo ${reported.protocol}. ${REPORTER_RESULT[input.action]}`,
        link: "/conta/denuncias",
      });
    }

    await recordAudit(
      tx,
      {
        action: "moderation.report.decided",
        actorType: "ADMIN",
        actorUserId: auth.userId,
        resourceType: "Report",
        resourceId: report.id,
        before: { status: report.status, postStatus: report.post?.status ?? null },
        after: {
          status,
          action: input.action,
          warned: warning,
          note: input.note,
          postId: report.post?.id ?? null,
          alsoResolved: others.map((other) => other.id),
        },
      },
      meta,
    );

    return {
      id: report.id,
      status,
      resolution: input.action,
      alsoResolved: others.length,
      creatorWarnings,
      warningLimitReached: creatorWarnings >= params.warningsAlertThreshold,
    };
  });
}
