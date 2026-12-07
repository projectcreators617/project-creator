/**
 * Contestação de retirada pelo criador (PRODUCT_SPEC §15.2): o criador explica por que o post
 * deve voltar, dentro do prazo configurado (`moderation.parameters.appealWindowDays`), e outra
 * pessoa da moderação decide: mantém a retirada ou devolve o post ao ar. O banco também recusa
 * a revisão por quem retirou (trigger) e qualquer mudança depois da decisão.
 */
import {
  MODERATION_MESSAGES,
  type AdminAppeal,
  type AppealDecisionInput,
  type AppealInput,
  type AppealStatus,
  type RemovedPost,
} from "@pc/contracts";
import type { PrismaClient } from "@pc/db";
import type { RequestMeta } from "../../shared/db.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../shared/errors.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { notify } from "../notifications/notifications.service.js";
import { getModerationParameters } from "../settings/settings.service.js";

const DAY_MS = 86_400_000;

async function ownCreatorId(db: PrismaClient, userId: string): Promise<string> {
  const creator = await db.creatorProfile.findUnique({ where: { userId }, select: { id: true } });
  if (!creator) throw new ForbiddenError();
  return creator.id;
}

function iso(date: Date | null): string | null {
  return date?.toISOString() ?? null;
}

const appealFields = {
  id: true,
  status: true,
  reason: true,
  decisionNote: true,
  createdAt: true,
  decidedAt: true,
} as const;

function appealDto(appeal: {
  id: string;
  status: AppealStatus;
  reason: string;
  decisionNote: string | null;
  createdAt: Date;
  decidedAt: Date | null;
}) {
  return {
    id: appeal.id,
    status: appeal.status,
    reason: appeal.reason,
    decisionNote: appeal.decisionNote,
    createdAt: appeal.createdAt.toISOString(),
    decidedAt: iso(appeal.decidedAt),
  };
}

/** Retiradas de posts do criador (a denúncia que levou à retirada de cada um). */
export async function listRemovedPosts(
  db: PrismaClient,
  auth: AuthContext,
  now = new Date(),
): Promise<RemovedPost[]> {
  const creatorId = await ownCreatorId(db, auth.userId);
  const { appealWindowDays } = await getModerationParameters(db);
  const reports = await db.report.findMany({
    where: {
      creatorId,
      resolution: "REMOVE_POST",
      resolvedAt: { not: null },
      post: { isNot: null },
    },
    orderBy: { resolvedAt: "desc" },
    take: 50,
    include: {
      post: { select: { id: true, title: true, status: true } },
      appeal: { select: appealFields },
    },
  });
  // Várias denúncias do mesmo post são resolvidas juntas: vale a primeira decisão.
  const seen = new Set<string>();
  const posts: RemovedPost[] = [];
  for (const report of [...reports].reverse()) {
    if (!report.post || !report.resolvedAt || seen.has(report.post.id)) continue;
    if (report.appeal === null && report.post.status !== "REMOVED_BY_MODERATION") continue;
    seen.add(report.post.id);
    const deadline = new Date(report.resolvedAt.getTime() + appealWindowDays * DAY_MS);
    posts.push({
      reportId: report.id,
      postId: report.post.id,
      title: report.post.title,
      removedAt: report.resolvedAt.toISOString(),
      removalNote: report.resolutionNote,
      appealDeadline: deadline.toISOString(),
      canAppeal: report.appeal === null && deadline > now,
      appeal: report.appeal ? appealDto(report.appeal) : null,
    });
  }
  return posts.reverse();
}

export async function createAppeal(
  db: PrismaClient,
  auth: AuthContext,
  reportId: string,
  input: AppealInput,
  meta: RequestMeta,
  now = new Date(),
): Promise<RemovedPost[]> {
  const creatorId = await ownCreatorId(db, auth.userId);
  const { appealWindowDays } = await getModerationParameters(db);
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Report" WHERE "id" = ${reportId}::uuid FOR UPDATE`;
    const report = await tx.report.findFirst({
      where: { id: reportId, creatorId },
      include: { post: { select: { id: true, status: true } }, appeal: { select: { id: true } } },
    });
    if (!report) throw new NotFoundError();
    if (
      report.resolution !== "REMOVE_POST" ||
      !report.resolvedAt ||
      report.post?.status !== "REMOVED_BY_MODERATION"
    ) {
      throw new ConflictError(MODERATION_MESSAGES.appealNotRemoved);
    }
    if (report.appeal) throw new ConflictError(MODERATION_MESSAGES.appealExists);
    // Outra denúncia do mesmo post já contestada conta como a mesma retirada.
    const sibling = await tx.moderationAppeal.count({
      where: { report: { postId: report.post.id } },
    });
    if (sibling > 0) throw new ConflictError(MODERATION_MESSAGES.appealExists);
    if (report.resolvedAt.getTime() + appealWindowDays * DAY_MS <= now.getTime()) {
      throw new ConflictError(MODERATION_MESSAGES.appealClosed);
    }
    const appeal = await tx.moderationAppeal.create({
      data: { reportId: report.id, reason: input.reason },
    });
    await recordAudit(
      tx,
      {
        action: "moderation.appeal.created",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "ModerationAppeal",
        resourceId: appeal.id,
        after: { reportId: report.id, postId: report.post.id },
      },
      meta,
    );
  });
  return listRemovedPosts(db, auth, now);
}

export async function listAppeals(
  db: PrismaClient,
  auth: AuthContext,
  status: AppealStatus,
): Promise<AdminAppeal[]> {
  const appeals = await db.moderationAppeal.findMany({
    where: { status },
    orderBy: { createdAt: status === "PENDING" ? "asc" : "desc" },
    take: 100,
    include: {
      report: {
        include: {
          post: { select: { id: true, title: true } },
          creator: { select: { handle: true, publicName: true } },
          resolvedBy: { select: { displayName: true } },
        },
      },
    },
  });
  return appeals.flatMap((appeal) => {
    const { report } = appeal;
    if (!report.post) return [];
    return [
      {
        ...appealDto(appeal),
        report: {
          protocol: report.protocol,
          category: report.category,
          resolutionNote: report.resolutionNote,
          resolvedAt: iso(report.resolvedAt),
          resolvedBy: report.resolvedBy?.displayName ?? null,
        },
        post: { id: report.post.id, title: report.post.title },
        creator: report.creator,
        canDecide: appeal.status === "PENDING" && report.resolvedByUserId !== auth.userId,
      },
    ];
  });
}

export async function decideAppeal(
  db: PrismaClient,
  auth: AuthContext,
  appealId: string,
  input: AppealDecisionInput,
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "ModerationAppeal" WHERE "id" = ${appealId}::uuid FOR UPDATE`;
    const appeal = await tx.moderationAppeal.findUnique({
      where: { id: appealId },
      include: {
        report: {
          include: {
            post: { select: { id: true, title: true, status: true, deletedAt: true } },
            creator: { select: { userId: true } },
          },
        },
      },
    });
    if (!appeal?.report.post) throw new NotFoundError();
    if (appeal.status !== "PENDING") throw new ConflictError(MODERATION_MESSAGES.appealDecided);
    if (appeal.report.resolvedByUserId === auth.userId) {
      throw new ConflictError(MODERATION_MESSAGES.appealSameModerator);
    }
    const post = appeal.report.post;
    const reversing = input.decision === "REVERSE";
    const status = reversing ? "REVERSED" : "UPHELD";
    await tx.moderationAppeal.update({
      where: { id: appeal.id },
      data: { status, decidedByUserId: auth.userId, decisionNote: input.note, decidedAt: now },
    });
    // Só volta ao ar o que continua retirado e não foi apagado pelo criador.
    const restored =
      reversing && post.status === "REMOVED_BY_MODERATION" && post.deletedAt === null;
    if (restored) {
      await tx.post.update({ where: { id: post.id }, data: { status: "PUBLISHED" } });
    }
    const label = post.title ? `"${post.title}"` : "Seu post";
    await notify(tx, {
      userId: appeal.report.creator.userId,
      type: "MODERATION_APPEAL_DECIDED",
      title: reversing ? "Contestação aceita" : "Contestação recusada",
      body: reversing
        ? `${label} voltou ao ar. ${input.note}`
        : `${label} continua fora do ar. Motivo: ${input.note}`,
      link: "/criador/moderacao",
    });
    await recordAudit(
      tx,
      {
        action: "moderation.appeal.decided",
        actorType: "ADMIN",
        actorUserId: auth.userId,
        resourceType: "ModerationAppeal",
        resourceId: appeal.id,
        before: { status: appeal.status, postStatus: post.status },
        after: { status, note: input.note, postId: post.id, restored },
      },
      meta,
    );
  });
}
