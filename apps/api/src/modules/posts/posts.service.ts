/**
 * Posts do criador (§7.1): rascunho, agendamento, publicação, arquivo e exclusão lógica.
 * Toda escrita acontece numa transação com auditoria. Quem lê passa por posts.access.ts.
 */
import {
  detectPersonalData,
  PARTICIPANT_MESSAGES,
  POST_MESSAGES,
  type ContentPolicyStatus,
  type OwnPost,
  type PostInput,
} from "@pc/contracts";
import type { MediaAsset, Prisma, PrismaClient } from "@pc/db";
import type { StorageProvider } from "../../providers/storage/index.js";
import type { Db, RequestMeta } from "../../shared/db.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../../shared/errors.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { recordAudit } from "../audit/audit.service.js";
import {
  getMediaLimits,
  mediaUrl,
  removeObjects,
  variantsOf,
  type MediaLimits,
} from "../media/media.service.js";
import { getLegalVersions } from "../settings/settings.service.js";
import { renderPostBody } from "./post-text.js";

export interface PostDeps {
  prisma: PrismaClient;
  storage: StorageProvider;
}

const SCHEDULE_MAX_DAYS = 365;

const postInclude = {
  media: { include: { media: true, poster: true }, orderBy: { position: "asc" } },
  previewImage: true,
  plans: { select: { planId: true } },
  participants: { select: { consentId: true, consent: { select: { revokedAt: true } } } },
} satisfies Prisma.PostInclude;

type PostRow = Prisma.PostGetPayload<{ include: typeof postInclude }>;

/** Mídia que não pode mais ser usada nem mostrada. */
const UNUSABLE_MEDIA = new Set(["DELETED", "REJECTED", "QUARANTINED"]);

// --- Criador -----------------------------------------------------------------------------

export async function requireCreator(db: Db, userId: string) {
  const creator = await db.creatorProfile.findUnique({
    where: { userId },
    select: { id: true, status: true, kycApprovedAt: true },
  });
  if (!creator) throw new ForbiddenError();
  if (creator.status === "SUSPENDED" || creator.status === "CLOSED") {
    throw new ForbiddenError("account_unavailable");
  }
  return creator;
}

type Creator = Awaited<ReturnType<typeof requireCreator>>;

async function loadOwnPost(db: Db, creatorId: string, postId: string): Promise<PostRow> {
  const post = await db.post.findUnique({ where: { id: postId }, include: postInclude });
  // Post de outro criador responde 404: não revela que existe.
  if (!post || post.creatorId !== creatorId || post.deletedAt) throw new NotFoundError();
  return post;
}

function assertEditable(post: PostRow) {
  if (post.status === "REMOVED_BY_MODERATION") {
    throw new ConflictError(POST_MESSAGES.removedByModeration);
  }
}

// --- DTO ---------------------------------------------------------------------------------

async function toOwnPost(deps: PostDeps, post: PostRow, limits: MediaLimits): Promise<OwnPost> {
  const thumb = async (asset: MediaAsset) =>
    asset.status === "READY" ? (await mediaUrl(deps, asset, "thumb", limits)).url : null;
  const media = await Promise.all(
    post.media.map(async ({ media: asset, poster }) => ({
      id: asset.id,
      kind: asset.kind,
      status: asset.status,
      url: await thumb(asset),
      poster: poster ? { id: poster.id, status: poster.status, url: await thumb(poster) } : null,
    })),
  );
  const previewKey =
    post.previewImage?.status === "READY" ? variantsOf(post.previewImage)["medium"]?.key : null;
  return {
    id: post.id,
    status: post.status,
    visibility: post.visibility,
    rating: post.rating,
    title: post.title,
    body: post.bodySource,
    bodyHtml: post.bodyHtml,
    previewTitle: post.previewTitle,
    previewText: post.previewText,
    previewImage:
      post.previewImage && previewKey
        ? { id: post.previewImage.id, url: deps.storage.publicUrl(previewKey) }
        : null,
    media,
    planIds: post.plans.map((item) => item.planId),
    people: post.people,
    participantIds: post.participants.map((item) => item.consentId),
    scheduledAt: post.scheduledAt?.toISOString() ?? null,
    publishedAt: post.publishedAt?.toISOString() ?? null,
    createdAt: post.createdAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
    personalDataWarnings: detectPersonalData(
      [post.title, post.bodySource, post.previewTitle, post.previewText].filter(Boolean).join("\n"),
    ),
  };
}

// --- Mídia do post -----------------------------------------------------------------------

interface CheckedMedia {
  media: MediaAsset[];
  /** Capa de cada vídeo, pelo id do vídeo. */
  posters: Map<string, MediaAsset>;
  preview: MediaAsset | null;
}

/**
 * Confere a mídia escolhida: do próprio criador, do tipo certo, utilizável, sem estar em
 * outro post e dentro dos limites de quantidade.
 */
async function checkMedia(
  db: Db,
  userId: string,
  postId: string | null,
  input: PostInput,
  limits: MediaLimits,
): Promise<CheckedMedia> {
  const ids = [...new Set(input.mediaIds)];
  if (ids.length !== input.mediaIds.length) {
    throw new ValidationError([{ field: "body.mediaIds", message: POST_MESSAGES.mediaInvalid }]);
  }
  const found = await db.mediaAsset.findMany({
    where: { id: { in: ids } },
    include: {
      postMedia: { select: { postId: true } },
      posterOf: { select: { postId: true } },
    },
  });
  const byId = new Map(found.map((asset) => [asset.id, asset]));
  const media = ids.map((id) => byId.get(id));
  for (const asset of media) {
    if (
      !asset ||
      asset.ownerId !== userId ||
      asset.purpose !== "POST" ||
      UNUSABLE_MEDIA.has(asset.status) ||
      (asset.postMedia && asset.postMedia.postId !== postId) ||
      (asset.posterOf && asset.posterOf.postId !== postId)
    ) {
      throw new ValidationError([{ field: "body.mediaIds", message: POST_MESSAGES.mediaInvalid }]);
    }
  }
  const ready = media as (MediaAsset & { postMedia: unknown })[];
  const images = ready.filter((asset) => asset.kind === "IMAGE").length;
  const videos = ready.length - images;
  if (images > limits.imagesPerPost) {
    throw new ValidationError([
      { field: "body.mediaIds", message: POST_MESSAGES.tooManyImages(limits.imagesPerPost) },
    ]);
  }
  if (videos > limits.videosPerPost) {
    throw new ValidationError([
      { field: "body.mediaIds", message: POST_MESSAGES.tooManyVideos(limits.videosPerPost) },
    ]);
  }

  const posters = await checkPosters(db, userId, postId, input, ready);

  let preview: MediaAsset | null = null;
  if (input.previewImageId) {
    const asset = await db.mediaAsset.findUnique({
      where: { id: input.previewImageId },
      include: { previewOf: { select: { id: true } } },
    });
    if (
      !asset ||
      asset.ownerId !== userId ||
      asset.purpose !== "POST_PREVIEW" ||
      UNUSABLE_MEDIA.has(asset.status) ||
      (asset.previewOf && asset.previewOf.id !== postId)
    ) {
      throw new ValidationError([
        { field: "body.previewImageId", message: POST_MESSAGES.mediaInvalid },
      ]);
    }
    preview = asset;
  }
  return { media: ready, posters, preview };
}

/**
 * Capas de vídeo (D64): imagem do próprio criador, enviada como mídia de post, que não está
 * na lista de mídia nem em outro post. Cada vídeo tem no máximo uma capa.
 */
async function checkPosters(
  db: Db,
  userId: string,
  postId: string | null,
  input: PostInput,
  media: MediaAsset[],
): Promise<Map<string, MediaAsset>> {
  const invalid = () =>
    new ValidationError([{ field: "body.posters", message: POST_MESSAGES.posterInvalid }]);
  const videos = new Set(media.filter((asset) => asset.kind === "VIDEO").map((asset) => asset.id));
  const mediaIds = new Set(media.map((asset) => asset.id));
  const posterIds = input.posters.map((item) => item.posterId);
  if (
    new Set(input.posters.map((item) => item.mediaId)).size !== input.posters.length ||
    new Set(posterIds).size !== posterIds.length ||
    input.posters.some((item) => !videos.has(item.mediaId) || mediaIds.has(item.posterId))
  ) {
    throw invalid();
  }
  if (posterIds.length === 0) return new Map();
  const found = await db.mediaAsset.findMany({
    where: { id: { in: posterIds } },
    include: {
      postMedia: { select: { postId: true } },
      posterOf: { select: { postId: true } },
    },
  });
  const byId = new Map(found.map((asset) => [asset.id, asset]));
  const posters = new Map<string, MediaAsset>();
  for (const { mediaId, posterId } of input.posters) {
    const asset = byId.get(posterId);
    if (
      !asset ||
      asset.ownerId !== userId ||
      asset.purpose !== "POST" ||
      asset.kind !== "IMAGE" ||
      UNUSABLE_MEDIA.has(asset.status) ||
      (asset.postMedia && asset.postMedia.postId !== postId) ||
      (asset.posterOf && asset.posterOf.postId !== postId)
    ) {
      throw invalid();
    }
    posters.set(mediaId, asset);
  }
  return posters;
}

/** Linhas de PostMedia na ordem escolhida, com a capa de cada vídeo. */
function mediaRows({ media, posters }: CheckedMedia) {
  return media.map((asset, position) => ({
    mediaId: asset.id,
    position,
    posterId: posters.get(asset.id)?.id ?? null,
  }));
}

/**
 * Planos que liberam o post (§7.1). Só com visibilidade PLANS, ao menos um e todos do
 * próprio criador (inativos valem: quem já assina continua com acesso). O banco confere de novo.
 */
async function checkPlans(db: Db, creatorId: string, input: PostInput): Promise<string[]> {
  if (input.visibility !== "PLANS") return [];
  const ids = [...new Set(input.planIds)];
  if (ids.length === 0) {
    throw new ValidationError([{ field: "body.planIds", message: POST_MESSAGES.plansRequired }]);
  }
  const owned = await db.plan.count({ where: { id: { in: ids }, creatorId } });
  if (owned !== ids.length) {
    throw new ValidationError([{ field: "body.planIds", message: POST_MESSAGES.plansInvalid }]);
  }
  return ids;
}

/**
 * Pessoas que aparecem no post (§15.1). Sem outras pessoas, a lista fica vazia; com outras,
 * só autorizações ativas do próprio criador (pode ficar vazia no rascunho: a publicação exige
 * ao menos uma). O banco confere de novo.
 */
async function checkParticipants(db: Db, creatorId: string, input: PostInput): Promise<string[]> {
  const ids = [...new Set(input.participantIds)];
  if (input.people === "NO_OTHERS") {
    if (ids.length > 0) {
      throw new ValidationError([
        { field: "body.participantIds", message: PARTICIPANT_MESSAGES.participantsNotAllowed },
      ]);
    }
    return [];
  }
  const active = await db.participantConsent.count({
    where: { id: { in: ids }, creatorId, revokedAt: null },
  });
  if (active !== ids.length) {
    throw new ValidationError([
      { field: "body.participantIds", message: PARTICIPANT_MESSAGES.participantsInvalid },
    ]);
  }
  return ids;
}

function participantRows(consentIds: string[]) {
  return consentIds.map((consentId) => ({ consentId }));
}

function planRows(planIds: string[]) {
  return planIds.map((planId) => ({ planId }));
}

function postData(input: PostInput) {
  return {
    title: input.title,
    bodySource: input.body,
    bodyHtml: renderPostBody(input.body),
    visibility: input.visibility,
    rating: input.rating,
    people: input.people,
    previewTitle: input.previewTitle,
    previewText: input.previewText,
  };
}

/** Marca como apagada a mídia que saiu do post (os arquivos saem depois da transação). */
export async function discardMedia(tx: Db, assets: MediaAsset[]): Promise<MediaAsset[]> {
  const removable = assets.filter((asset) => asset.status !== "QUARANTINED");
  if (removable.length > 0) {
    await tx.mediaAsset.updateMany({
      where: { id: { in: removable.map((asset) => asset.id) } },
      data: { status: "DELETED", deletedAt: new Date() },
    });
  }
  return removable;
}

export async function removeFiles(storage: StorageProvider, assets: MediaAsset[]) {
  for (const asset of assets) await removeObjects(storage, asset);
}

// --- Regras de publicação ----------------------------------------------------------------

async function assertContentPolicyAccepted(db: Db, userId: string) {
  const { contentPolicy } = await getLegalVersions(db);
  const accepted = await db.consentRecord.findFirst({
    where: { userId, kind: "CONTENT_POLICY", version: contentPolicy },
    select: { id: true },
  });
  if (!accepted) throw new ForbiddenError("content_policy_required");
}

/** O que precisa valer para um post ficar visível (publicado ou agendado). */
function assertPublishable(post: PostRow, creator: Creator) {
  if (!post.bodySource.trim() && post.media.length === 0) {
    throw new ConflictError(POST_MESSAGES.empty);
  }
  if (
    post.media.some(
      ({ media, poster }) => media.status !== "READY" || (poster && poster.status !== "READY"),
    )
  ) {
    throw new ConflictError(POST_MESSAGES.mediaNotReady);
  }
  // Post com outras pessoas só vai ao ar com autorização ativa de cada uma (§15.1).
  if (
    post.people === "WITH_PARTICIPANTS" &&
    (post.participants.length === 0 || post.participants.some(({ consent }) => consent.revokedAt))
  ) {
    throw new ConflictError(PARTICIPANT_MESSAGES.participantsRequired);
  }
  // Conteúdo exclusivo exige identidade verificada (§15.1).
  if (post.visibility !== "PUBLIC" && !creator.kycApprovedAt) {
    throw new ForbiddenError("kyc_required");
  }
}

async function audit(
  tx: Db,
  auth: AuthContext,
  action: string,
  post: { id: string },
  meta: RequestMeta,
  after?: Prisma.InputJsonObject,
) {
  await recordAudit(
    tx,
    {
      action,
      actorType: "USER",
      actorUserId: auth.userId,
      resourceType: "Post",
      resourceId: post.id,
      ...(after ? { after } : {}),
    },
    meta,
  );
}

// --- Casos de uso ------------------------------------------------------------------------

export async function listOwnPosts(
  deps: PostDeps,
  auth: AuthContext,
  status?: OwnPost["status"],
): Promise<OwnPost[]> {
  const creator = await requireCreator(deps.prisma, auth.userId);
  const [posts, limits] = await Promise.all([
    deps.prisma.post.findMany({
      where: { creatorId: creator.id, deletedAt: null, ...(status ? { status } : {}) },
      include: postInclude,
      orderBy: { updatedAt: "desc" },
      take: 100,
    }),
    getMediaLimits(deps.prisma),
  ]);
  return Promise.all(posts.map((post) => toOwnPost(deps, post, limits)));
}

export async function getOwnPost(
  deps: PostDeps,
  auth: AuthContext,
  postId: string,
): Promise<OwnPost> {
  const creator = await requireCreator(deps.prisma, auth.userId);
  const post = await loadOwnPost(deps.prisma, creator.id, postId);
  return toOwnPost(deps, post, await getMediaLimits(deps.prisma));
}

export async function createPost(
  deps: PostDeps,
  auth: AuthContext,
  input: PostInput,
  meta: RequestMeta,
): Promise<OwnPost> {
  const { post, limits } = await deps.prisma.$transaction(async (tx) => {
    const creator = await requireCreator(tx, auth.userId);
    const limits = await getMediaLimits(tx);
    const checked = await checkMedia(tx, auth.userId, null, input, limits);
    const planIds = await checkPlans(tx, creator.id, input);
    const participantIds = await checkParticipants(tx, creator.id, input);
    const created = await tx.post.create({
      data: {
        creatorId: creator.id,
        ...postData(input),
        previewImageId: checked.preview?.id ?? null,
        media: { create: mediaRows(checked) },
        plans: { create: planRows(planIds) },
        participants: { create: participantRows(participantIds) },
      },
      include: postInclude,
    });
    await audit(tx, auth, "post.created", created, meta);
    return { post: created, limits };
  });
  return toOwnPost(deps, post, limits);
}

export async function updatePost(
  deps: PostDeps,
  auth: AuthContext,
  postId: string,
  input: PostInput,
  meta: RequestMeta,
): Promise<OwnPost> {
  const { post, limits, discarded } = await deps.prisma.$transaction(async (tx) => {
    const creator = await requireCreator(tx, auth.userId);
    const current = await loadOwnPost(tx, creator.id, postId);
    assertEditable(current);
    const limits = await getMediaLimits(tx);
    const checked = await checkMedia(tx, auth.userId, current.id, input, limits);
    const planIds = await checkPlans(tx, creator.id, input);
    const participantIds = await checkParticipants(tx, creator.id, input);
    const { preview } = checked;

    // Arquivo ou capa que saiu do post é descartado (uma capa pode virar mídia e vice-versa).
    const keep = new Set([
      ...checked.media.map((asset) => asset.id),
      ...[...checked.posters.values()].map((asset) => asset.id),
    ]);
    const removedMedia = current.media
      .flatMap(({ media: asset, poster }) => (poster ? [asset, poster] : [asset]))
      .filter((asset) => !keep.has(asset.id));
    const removedPreview =
      current.previewImage && current.previewImage.id !== preview?.id ? [current.previewImage] : [];

    await tx.postMedia.deleteMany({ where: { postId: current.id } });
    await tx.postPlan.deleteMany({ where: { postId: current.id } });
    await tx.postParticipant.deleteMany({ where: { postId: current.id } });
    const updated = await tx.post.update({
      where: { id: current.id },
      data: {
        ...postData(input),
        previewImage: preview ? { connect: { id: preview.id } } : { disconnect: true },
        media: { create: mediaRows(checked) },
        plans: { create: planRows(planIds) },
        participants: { create: participantRows(participantIds) },
      },
      include: postInclude,
    });
    // Post visível continua tendo de cumprir as regras de publicação.
    if (updated.status === "PUBLISHED" || updated.status === "SCHEDULED") {
      assertPublishable(updated, creator);
    }
    const discarded = await discardMedia(tx, [...removedMedia, ...removedPreview]);
    await audit(tx, auth, "post.updated", updated, meta);
    return { post: updated, limits, discarded };
  });
  await removeFiles(deps.storage, discarded);
  return toOwnPost(deps, post, limits);
}

export async function publishPost(
  deps: PostDeps,
  auth: AuthContext,
  postId: string,
  scheduledAt: string | null,
  meta: RequestMeta,
): Promise<OwnPost> {
  const now = new Date();
  const when = scheduledAt ? new Date(scheduledAt) : null;
  if (when && when.getTime() <= now.getTime()) {
    throw new ValidationError([
      { field: "body.scheduledAt", message: POST_MESSAGES.scheduleInPast },
    ]);
  }
  if (when && when.getTime() > now.getTime() + SCHEDULE_MAX_DAYS * 86_400_000) {
    throw new ValidationError([
      { field: "body.scheduledAt", message: POST_MESSAGES.scheduleTooFar },
    ]);
  }
  const { post, limits } = await deps.prisma.$transaction(async (tx) => {
    const creator = await requireCreator(tx, auth.userId);
    const current = await loadOwnPost(tx, creator.id, postId);
    if (current.status !== "DRAFT" && current.status !== "SCHEDULED") {
      throw new ConflictError("Só rascunhos e posts agendados podem ser publicados.");
    }
    await assertContentPolicyAccepted(tx, auth.userId);
    assertPublishable(current, creator);
    const updated = await tx.post.update({
      where: { id: current.id },
      data: when
        ? { status: "SCHEDULED", scheduledAt: when }
        : { status: "PUBLISHED", publishedAt: now, scheduledAt: null },
      include: postInclude,
    });
    await audit(tx, auth, when ? "post.scheduled" : "post.published", updated, meta, {
      visibility: updated.visibility,
      ...(when ? { scheduledAt: when.toISOString() } : {}),
    });
    return { post: updated, limits: await getMediaLimits(tx) };
  });
  return toOwnPost(deps, post, limits);
}

/** Muda o estado se o post estiver no estado esperado (agendado → rascunho etc.). */
async function transition(
  deps: PostDeps,
  auth: AuthContext,
  postId: string,
  from: OwnPost["status"],
  data: Prisma.PostUpdateInput,
  action: string,
  meta: RequestMeta,
  check?: (post: PostRow, creator: Creator) => void,
): Promise<OwnPost> {
  const { post, limits } = await deps.prisma.$transaction(async (tx) => {
    const creator = await requireCreator(tx, auth.userId);
    const current = await loadOwnPost(tx, creator.id, postId);
    if (current.status !== from) {
      throw new ConflictError("O post não está mais nesse estado. Recarregue a página.");
    }
    check?.(current, creator);
    const updated = await tx.post.update({
      where: { id: current.id },
      data,
      include: postInclude,
    });
    await audit(tx, auth, action, updated, meta);
    return { post: updated, limits: await getMediaLimits(tx) };
  });
  return toOwnPost(deps, post, limits);
}

export const unschedulePost = (deps: PostDeps, auth: AuthContext, id: string, meta: RequestMeta) =>
  transition(
    deps,
    auth,
    id,
    "SCHEDULED",
    { status: "DRAFT", scheduledAt: null },
    "post.unscheduled",
    meta,
  );

export const archivePost = (deps: PostDeps, auth: AuthContext, id: string, meta: RequestMeta) =>
  transition(deps, auth, id, "PUBLISHED", { status: "ARCHIVED" }, "post.archived", meta);

export const unarchivePost = (deps: PostDeps, auth: AuthContext, id: string, meta: RequestMeta) =>
  transition(
    deps,
    auth,
    id,
    "ARCHIVED",
    { status: "PUBLISHED" },
    "post.unarchived",
    meta,
    assertPublishable,
  );

/** Exclusão lógica (§7.1): o post some de todo lugar e os arquivos são apagados. */
export async function deletePost(
  deps: PostDeps,
  auth: AuthContext,
  postId: string,
  meta: RequestMeta,
): Promise<void> {
  const discarded = await deps.prisma.$transaction(async (tx) => {
    const creator = await requireCreator(tx, auth.userId);
    const current = await loadOwnPost(tx, creator.id, postId);
    // Removido pela moderação: evidência preservada (§15).
    assertEditable(current);
    await tx.post.update({ where: { id: current.id }, data: { deletedAt: new Date() } });
    const assets = current.media.flatMap(({ media, poster }) =>
      poster ? [media, poster] : [media],
    );
    if (current.previewImage) assets.push(current.previewImage);
    const discarded = await discardMedia(tx, assets);
    await audit(tx, auth, "post.deleted", current, meta);
    return discarded;
  });
  await removeFiles(deps.storage, discarded);
}

// --- Política de Conteúdo (§15.3) ------------------------------------------------------------

export async function getContentPolicyStatus(
  db: Db,
  auth: AuthContext,
): Promise<ContentPolicyStatus> {
  const { contentPolicy } = await getLegalVersions(db);
  const accepted = await db.consentRecord.findFirst({
    where: { userId: auth.userId, kind: "CONTENT_POLICY", version: contentPolicy },
    select: { id: true },
  });
  return { version: contentPolicy, accepted: accepted !== null };
}

export async function acceptContentPolicy(
  prisma: PrismaClient,
  auth: AuthContext,
  version: string,
  meta: RequestMeta,
): Promise<ContentPolicyStatus> {
  await requireCreator(prisma, auth.userId);
  const { contentPolicy } = await getLegalVersions(prisma);
  // Só a versão vigente: aceitar uma versão antiga (tela desatualizada) não vale.
  if (version !== contentPolicy) {
    throw new ConflictError("A Política de Conteúdo mudou. Recarregue a página e leia de novo.");
  }
  const status = await getContentPolicyStatus(prisma, auth);
  if (status.accepted) return status;
  await prisma.$transaction(async (tx) => {
    const record = await tx.consentRecord.create({
      data: {
        userId: auth.userId,
        kind: "CONTENT_POLICY",
        version,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });
    await recordAudit(
      tx,
      {
        action: "consent.content_policy.accepted",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "ConsentRecord",
        resourceId: record.id,
        after: { version },
      },
      meta,
    );
  });
  return { version, accepted: true };
}

// --- Agendamento (job) ----------------------------------------------------------------------

/**
 * Publica os posts agendados que já chegaram na hora (job a cada minuto). Repete as regras
 * de publicação: criador suspenso ou sem verificação não publica exclusivo.
 */
export async function publishDuePosts(prisma: PrismaClient, now = new Date()): Promise<number> {
  const due = await prisma.post.findMany({
    where: { status: "SCHEDULED", scheduledAt: { lte: now }, deletedAt: null },
    select: { id: true },
    take: 500,
  });
  let published = 0;
  for (const { id } of due) {
    const done = await prisma.$transaction(async (tx) => {
      const post = await tx.post.findUnique({
        where: { id },
        include: {
          ...postInclude,
          creator: { select: { id: true, status: true, kycApprovedAt: true } },
        },
      });
      if (!post || post.status !== "SCHEDULED" || post.deletedAt) return false;
      const creatorOk = post.creator.status === "ONBOARDING" || post.creator.status === "ACTIVE";
      let reason: string | null = creatorOk ? null : "creator_unavailable";
      if (!reason) {
        try {
          assertPublishable(post, post.creator);
        } catch {
          // Regra deixou de valer depois do agendamento: volta para rascunho, com registro.
          reason = "rules_not_met";
        }
      }
      await tx.post.update({
        where: { id },
        data: reason
          ? { status: "DRAFT", scheduledAt: null }
          : { status: "PUBLISHED", publishedAt: now },
      });
      await recordAudit(
        tx,
        {
          action: reason ? "post.schedule_canceled" : "post.published",
          actorType: "SYSTEM",
          resourceType: "Post",
          resourceId: id,
          ...(reason ? { after: { reason } } : {}),
        },
        { ipAddress: null, userAgent: null, requestId: null },
      );
      return !reason;
    });
    if (done) published += 1;
  }
  return published;
}
