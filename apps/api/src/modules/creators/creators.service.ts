/**
 * Entrada de criadores (D07): candidatura revisada pelo admin ou convite de uso único.
 * Toda escrita acontece numa transação com auditoria; e-mails entram na fila na mesma
 * transação (ADR 0007).
 */
import {
  CREATOR_MESSAGES,
  externalLinkSchema,
  type AcceptInviteRequest,
  type AdminApplication,
  type CreatorApplication,
  type CreatorApplicationRequest,
  type CreatorApplicationStatus,
  type CreatorStatusResponse,
} from "@pc/contracts";
import type { Prisma, PrismaClient } from "@pc/db";
import type { PgBoss } from "pg-boss";
import { z } from "zod";
import type { Config } from "../../config/env.js";
import {
  creatorApplicationApprovedMessage,
  creatorApplicationReceivedMessage,
  creatorApplicationRejectedMessage,
  creatorInviteMessage,
} from "../../emails/templates.js";
import { enqueueEmail } from "../../jobs/email.job.js";
import type { StorageProvider } from "../../providers/storage/index.js";
import { addHours } from "../../shared/dates.js";
import type { Db, RequestMeta } from "../../shared/db.js";
import {
  ConflictError,
  ForbiddenError,
  InvalidTokenError,
  NotFoundError,
  ValidationError,
} from "../../shared/errors.js";
import type { DataEncryptor } from "../../shared/security/encryption.js";
import { generateToken, hashToken } from "../../shared/security/tokens.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { isUniqueViolation } from "../auth/auth.service.js";
import { recordAudit } from "../audit/audit.service.js";
import { notify } from "../notifications/notifications.service.js";

export interface CreatorDeps {
  config: Config;
  prisma: PrismaClient;
  boss: PgBoss;
  encryptor: DataEncryptor;
  storage: StorageProvider;
}

const HANDLE_TAKEN = "Este @ já está em uso. Escolha outro.";

const creatorLimitsSchema = z.object({
  maxCategories: z.number().int().min(1).max(3),
  maxLinks: z.number().int().min(0).max(5),
  inviteTtlDays: z.number().int().min(1).max(90),
});
export type CreatorLimits = z.infer<typeof creatorLimitsSchema>;

/** Limites vigentes (PlatformSetting `creator.limits`, criado pelo seed:base). */
export async function getCreatorLimits(db: Db): Promise<CreatorLimits> {
  const setting = await db.platformSetting.findUnique({ where: { key: "creator.limits" } });
  if (!setting) throw new Error("Configuração creator.limits ausente: rode `pnpm db:seed`.");
  return creatorLimitsSchema.parse(setting.value);
}

export async function listActiveCategories(db: Db) {
  return db.category.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, slug: true, name: true },
  });
}

/** Confere as categorias contra as ativas e o limite. Devolve os ids na ordem pedida. */
export async function resolveCategoryIds(db: Db, slugs: string[], limits: CreatorLimits) {
  if (slugs.length > limits.maxCategories) {
    throw new ValidationError([
      { field: "body.categorySlugs", message: CREATOR_MESSAGES.categoriesTooMany },
    ]);
  }
  const active = await listActiveCategories(db);
  const bySlug = new Map(active.map((category) => [category.slug, category.id]));
  const ids = slugs.map((slug) => bySlug.get(slug));
  if (ids.some((id) => id === undefined)) {
    throw new ValidationError([
      { field: "body.categorySlugs", message: "Escolha categorias da lista." },
    ]);
  }
  return ids as string[];
}

export function assertLinksWithinLimit(links: unknown[], limits: CreatorLimits, field: string) {
  if (links.length > limits.maxLinks) {
    throw new ValidationError([{ field, message: CREATOR_MESSAGES.linksTooMany }]);
  }
}

async function assertHandleFree(db: Db, handle: string, field: string) {
  const taken = await db.creatorProfile.findUnique({ where: { handle }, select: { id: true } });
  if (taken) throw new ValidationError([{ field, message: HANDLE_TAKEN }]);
}

function assertCanBecomeCreator(auth: AuthContext) {
  if (!auth.user.emailVerifiedAt) throw new ForbiddenError("email_not_verified");
}

type ApplicationRow = Prisma.CreatorApplicationGetPayload<object>;

function toApplication(row: ApplicationRow): CreatorApplication {
  return {
    id: row.id,
    status: row.status,
    desiredHandle: row.desiredHandle,
    pitch: row.pitch,
    links: z.array(externalLinkSchema).catch([]).parse(row.links),
    categorySlugs: row.categorySlugs,
    createdAt: row.createdAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    decisionReason: row.decisionReason,
  };
}

function webUrl(config: Config, path: string): string {
  return new URL(path, config.APP_WEB_URL).toString();
}

// --- Usuário ------------------------------------------------------------------------

export async function getCreatorStatus(db: Db, userId: string): Promise<CreatorStatusResponse> {
  const [profile, application] = await Promise.all([
    db.creatorProfile.findUnique({ where: { userId }, select: { handle: true } }),
    db.creatorApplication.findFirst({ where: { userId }, orderBy: { createdAt: "desc" } }),
  ]);
  return {
    creatorHandle: profile?.handle ?? null,
    application: application ? toApplication(application) : null,
  };
}

export async function applyAsCreator(
  deps: CreatorDeps,
  auth: AuthContext,
  input: CreatorApplicationRequest,
  meta: RequestMeta,
): Promise<CreatorApplication> {
  assertCanBecomeCreator(auth);
  return deps.prisma.$transaction(async (tx) => {
    if (await tx.creatorProfile.findUnique({ where: { userId: auth.userId } })) {
      throw new ConflictError("Você já tem um perfil de criador.");
    }
    const limits = await getCreatorLimits(tx);
    assertLinksWithinLimit(input.links, limits, "body.links");
    await resolveCategoryIds(tx, input.categorySlugs, limits);
    await assertHandleFree(tx, input.desiredHandle, "body.desiredHandle");

    let created: ApplicationRow;
    try {
      created = await tx.creatorApplication.create({
        data: {
          userId: auth.userId,
          desiredHandle: input.desiredHandle,
          pitch: input.pitch,
          links: input.links,
          categorySlugs: input.categorySlugs,
        },
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError("Você já tem uma candidatura em análise.");
      }
      throw error;
    }
    await recordAudit(
      tx,
      {
        action: "creator.application.submitted",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "CreatorApplication",
        resourceId: created.id,
        after: { desiredHandle: created.desiredHandle, categorySlugs: created.categorySlugs },
      },
      meta,
    );
    await enqueueEmail(
      deps,
      creatorApplicationReceivedMessage({
        to: auth.user.email,
        displayName: auth.user.displayName,
        statusUrl: webUrl(deps.config, "/conta/criador"),
      }),
      { tx },
    );
    return toApplication(created);
  });
}

export async function withdrawApplication(
  deps: Pick<CreatorDeps, "prisma">,
  auth: AuthContext,
  meta: RequestMeta,
): Promise<void> {
  await deps.prisma.$transaction(async (tx) => {
    const pending = await tx.creatorApplication.findFirst({
      where: { userId: auth.userId, status: "PENDING" },
    });
    if (!pending) throw new NotFoundError("Nenhuma candidatura em análise.");
    await tx.creatorApplication.update({
      where: { id: pending.id },
      data: { status: "WITHDRAWN" },
    });
    await recordAudit(
      tx,
      {
        action: "creator.application.withdrawn",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "CreatorApplication",
        resourceId: pending.id,
      },
      meta,
    );
  });
}

// --- Criação do perfil (aprovação ou convite) ---------------------------------------------

async function createCreatorProfile(
  tx: Prisma.TransactionClient,
  input: { userId: string; handle: string; publicName: string; categoryIds: string[] },
  field: string,
) {
  await assertHandleFree(tx, input.handle, field);
  try {
    const profile = await tx.creatorProfile.create({
      data: {
        userId: input.userId,
        handle: input.handle,
        publicName: input.publicName,
        categories: { create: input.categoryIds.map((categoryId) => ({ categoryId })) },
      },
    });
    // Só promove contas comuns: administradores continuam administradores.
    await tx.user.updateMany({
      where: { id: input.userId, role: "USER" },
      data: { role: "CREATOR" },
    });
    return profile;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ValidationError([{ field, message: HANDLE_TAKEN }]);
    throw error;
  }
}

// --- Admin ------------------------------------------------------------------------------

export async function listApplicationsForReview(
  db: Db,
  status: CreatorApplicationStatus,
): Promise<AdminApplication[]> {
  const rows = await db.creatorApplication.findMany({
    where: { status },
    // Fila: as mais antigas primeiro.
    orderBy: { createdAt: "asc" },
    take: 100,
    include: { user: { select: { id: true, displayName: true, email: true } } },
  });
  return rows.map((row) => ({ ...toApplication(row), applicant: row.user }));
}

async function loadPendingApplication(tx: Prisma.TransactionClient, id: string) {
  const application = await tx.creatorApplication.findUnique({
    where: { id },
    include: { user: true },
  });
  if (!application) throw new NotFoundError();
  if (application.status !== "PENDING") {
    throw new ConflictError("Esta candidatura já foi decidida.");
  }
  return application;
}

export async function approveApplication(
  deps: CreatorDeps,
  admin: AuthContext,
  applicationId: string,
  meta: RequestMeta,
): Promise<{ handle: string }> {
  return deps.prisma.$transaction(async (tx) => {
    const application = await loadPendingApplication(tx, applicationId);
    const applicant = application.user;
    if (applicant.deletedAt || applicant.status !== "ACTIVE") {
      throw new ConflictError("A conta do candidato não está ativa.");
    }
    if (await tx.creatorProfile.findUnique({ where: { userId: applicant.id } })) {
      throw new ConflictError("O candidato já tem perfil de criador.");
    }
    const limits = await getCreatorLimits(tx);
    const categoryIds = await resolveCategoryIds(tx, application.categorySlugs, limits);
    const now = new Date();

    await tx.creatorApplication.update({
      where: { id: application.id },
      data: { status: "APPROVED", reviewedById: admin.userId, reviewedAt: now },
    });
    const profile = await createCreatorProfile(
      tx,
      {
        userId: applicant.id,
        handle: application.desiredHandle,
        publicName: applicant.displayName,
        categoryIds,
      },
      "desiredHandle",
    );
    await recordAudit(
      tx,
      {
        action: "creator.application.approved",
        actorType: "ADMIN",
        actorUserId: admin.userId,
        resourceType: "CreatorApplication",
        resourceId: application.id,
        after: { creatorProfileId: profile.id, handle: profile.handle },
      },
      meta,
    );
    await notify(tx, {
      userId: applicant.id,
      type: "CREATOR_APPLICATION_APPROVED",
      title: "Candidatura aprovada",
      body: "Seu perfil de criador foi criado. Complete o perfil e verifique sua identidade.",
      link: "/criador",
    });
    await enqueueEmail(
      deps,
      creatorApplicationApprovedMessage({
        to: applicant.email,
        displayName: applicant.displayName,
        handle: profile.handle,
        panelUrl: webUrl(deps.config, "/criador"),
      }),
      { tx },
    );
    return { handle: profile.handle };
  });
}

export async function rejectApplication(
  deps: CreatorDeps,
  admin: AuthContext,
  applicationId: string,
  reason: string,
  meta: RequestMeta,
): Promise<void> {
  await deps.prisma.$transaction(async (tx) => {
    const application = await loadPendingApplication(tx, applicationId);
    await tx.creatorApplication.update({
      where: { id: application.id },
      data: {
        status: "REJECTED",
        reviewedById: admin.userId,
        reviewedAt: new Date(),
        decisionReason: reason,
      },
    });
    await recordAudit(
      tx,
      {
        action: "creator.application.rejected",
        actorType: "ADMIN",
        actorUserId: admin.userId,
        resourceType: "CreatorApplication",
        resourceId: application.id,
      },
      meta,
    );
    await notify(tx, {
      userId: application.user.id,
      type: "CREATOR_APPLICATION_REJECTED",
      title: "Candidatura não aprovada",
      body: "Veja o motivo na página da candidatura.",
      link: "/conta/criador",
    });
    await enqueueEmail(
      deps,
      creatorApplicationRejectedMessage({
        to: application.user.email,
        displayName: application.user.displayName,
        reason,
        statusUrl: webUrl(deps.config, "/conta/criador"),
      }),
      { tx },
    );
  });
}

export async function createInvite(
  deps: CreatorDeps,
  admin: AuthContext,
  email: string,
  meta: RequestMeta,
): Promise<void> {
  await deps.prisma.$transaction(async (tx) => {
    const limits = await getCreatorLimits(tx);
    const token = generateToken();
    const invite = await tx.creatorInvite.create({
      data: {
        tokenHash: hashToken(token),
        email,
        createdById: admin.userId,
        expiresAt: addHours(new Date(), limits.inviteTtlDays * 24),
      },
    });
    await recordAudit(
      tx,
      {
        action: "creator.invite.created",
        actorType: "ADMIN",
        actorUserId: admin.userId,
        resourceType: "CreatorInvite",
        resourceId: invite.id,
      },
      meta,
    );
    const url = new URL("/convite-criador", deps.config.APP_WEB_URL);
    // Token no fragmento (#): não vai para logs de servidor nem para o Referer.
    url.hash = `token=${token}`;
    await enqueueEmail(
      deps,
      creatorInviteMessage({ to: email, url: url.toString(), ttlDays: limits.inviteTtlDays }),
      { tx },
    );
  });
}

export async function acceptInvite(
  deps: CreatorDeps,
  auth: AuthContext,
  input: AcceptInviteRequest,
  meta: RequestMeta,
): Promise<{ handle: string }> {
  assertCanBecomeCreator(auth);
  return deps.prisma.$transaction(async (tx) => {
    const invite = await tx.creatorInvite.findUnique({
      where: { tokenHash: hashToken(input.token) },
    });
    const now = new Date();
    // Mesmo erro para todos os casos: não revela se o convite existe ou para quem é.
    if (
      !invite ||
      invite.usedAt ||
      invite.revokedAt ||
      invite.expiresAt <= now ||
      invite.email !== auth.user.email
    ) {
      throw new InvalidTokenError();
    }
    if (await tx.creatorProfile.findUnique({ where: { userId: auth.userId } })) {
      throw new ConflictError("Você já tem um perfil de criador.");
    }
    // Marca o uso primeiro, condicionado a ainda não ter sido usado (corrida entre abas).
    const claimed = await tx.creatorInvite.updateMany({
      where: { id: invite.id, usedAt: null },
      data: { usedAt: now, usedById: auth.userId },
    });
    if (claimed.count !== 1) throw new InvalidTokenError();

    const profile = await createCreatorProfile(
      tx,
      {
        userId: auth.userId,
        handle: input.desiredHandle,
        publicName: auth.user.displayName,
        categoryIds: [],
      },
      "body.desiredHandle",
    );
    // Candidatura pendente perde o sentido: a pessoa já é criadora.
    await tx.creatorApplication.updateMany({
      where: { userId: auth.userId, status: "PENDING" },
      data: { status: "WITHDRAWN" },
    });
    await recordAudit(
      tx,
      {
        action: "creator.invite.accepted",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "CreatorInvite",
        resourceId: invite.id,
        after: { creatorProfileId: profile.id, handle: profile.handle },
      },
      meta,
    );
    return { handle: profile.handle };
  });
}
