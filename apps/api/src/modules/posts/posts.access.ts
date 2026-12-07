/**
 * Leitura de posts e controle de acesso (§7.3). Regra de ouro: o servidor decide quem vê
 * o quê. Post exclusivo sem direito de acesso sai sem texto e sem mídia (só a prévia
 * escolhida pelo criador), e a URL de cada arquivo só é emitida depois da mesma conferência:
 * mudar id, endereço ou parâmetro nunca libera conteúdo.
 */
import type { MediaVariant, PublicPost } from "@pc/contracts";
import type { Prisma } from "@pc/db";
import type { Db } from "../../shared/db.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../shared/errors.js";
import { getMediaLimits, mediaUrl, variantsOf, type MediaLimits } from "../media/media.service.js";
import { accessiblePlanIds } from "../subscriptions/subscriptions.service.js";
import type { PostDeps } from "./posts.service.js";

const PAGE_SIZE = 20;

export type AccessDeps = PostDeps;

/** Quem está lendo: id do usuário logado ou null (visitante). */
export type Viewer = string | null;

/** Criador cuja página pode ser vista: em configuração ou ativo, com conta ativa. */
const visibleCreatorWhere = {
  status: { in: ["ONBOARDING", "ACTIVE"] },
  user: { status: "ACTIVE", deletedAt: null },
} satisfies Prisma.CreatorProfileWhereInput;

const publicPostInclude = {
  media: { include: { media: true, poster: true }, orderBy: { position: "asc" } },
  previewImage: true,
  creator: { select: { id: true, userId: true } },
  plans: { select: { plan: { select: { id: true, name: true } } } },
} satisfies Prisma.PostInclude;

type PublicPostRow = Prisma.PostGetPayload<{ include: typeof publicPostInclude }>;

/**
 * Criador suspenso (D53, ADR 0029): some para todos, menos para quem ainda tem assinatura
 * aberta com ele, que mantém o acesso até o fim do período pago. O direito a cada post
 * exclusivo continua sendo conferido por `accessiblePlanIds`.
 */
function creatorVisibleTo(viewer: Viewer): Prisma.CreatorProfileWhereInput {
  if (!viewer) return visibleCreatorWhere;
  return {
    OR: [
      visibleCreatorWhere,
      {
        status: "SUSPENDED",
        user: { deletedAt: null },
        subscriptions: {
          some: {
            subscriberUserId: viewer,
            status: { in: ["ACTIVE", "PAST_DUE", "CANCELED_AT_PERIOD_END"] },
          },
        },
      },
    ],
  };
}

function publishedWhere(viewer: Viewer): Prisma.PostWhereInput {
  return { status: "PUBLISHED", deletedAt: null, creator: creatorVisibleTo(viewer) };
}

/** O que o leitor pode ver de um criador: dono ou planos com acesso agora (§9.2). */
export interface ViewerAccess {
  isOwner: boolean;
  planIds: ReadonlySet<string>;
}

const NO_ACCESS: ViewerAccess = { isOwner: false, planIds: new Set() };

/** Calculado no servidor a cada leitura; uma consulta por criador, não por post. */
export async function resolveViewerAccess(
  db: Db,
  viewer: Viewer,
  creator: { id: string; userId: string },
): Promise<ViewerAccess> {
  if (!viewer) return NO_ACCESS;
  if (viewer === creator.userId) return { isOwner: true, planIds: new Set() };
  return { isOwner: false, planIds: await accessiblePlanIds(db, viewer, creator.id) };
}

/** Direito de ver o conteúdo completo do post (§7.1). */
export function canViewPost(
  access: ViewerAccess,
  post: { visibility: PublicPostRow["visibility"]; plans: { plan: { id: string } }[] },
): boolean {
  if (post.visibility === "PUBLIC" || access.isOwner) return true;
  if (post.visibility === "ALL_SUBSCRIBERS") return access.planIds.size > 0;
  return post.plans.some(({ plan }) => access.planIds.has(plan.id));
}

async function toPublicPost(
  deps: AccessDeps,
  access: ViewerAccess,
  post: PublicPostRow,
  limits: MediaLimits,
): Promise<PublicPost> {
  const base = {
    id: post.id,
    // Publicado sempre tem data (CHECK no banco).
    publishedAt: (post.publishedAt ?? post.createdAt).toISOString(),
    visibility: post.visibility,
    rating: post.rating,
    plans: post.visibility === "PLANS" ? post.plans.map(({ plan }) => plan) : [],
  };
  if (!canViewPost(access, post)) {
    const previewKey =
      post.previewImage?.status === "READY" ? variantsOf(post.previewImage)["medium"]?.key : null;
    return {
      ...base,
      locked: true,
      title: null,
      bodyHtml: null,
      media: [],
      preview: {
        title: post.previewTitle,
        text: post.previewText,
        imageUrl: previewKey ? deps.storage.publicUrl(previewKey) : null,
      },
    };
  }
  const media = await Promise.all(
    post.media
      .filter(({ media: asset }) => asset.status === "READY")
      .map(async ({ media: asset, poster }) => {
        const { url, expiresAt } = await mediaUrl(deps, asset, "medium", limits);
        const variant = variantsOf(asset)["medium"];
        // A capa só sai junto com o vídeo, para quem já pode vê-lo (mesma regra de acesso).
        const posterUrl =
          poster?.status === "READY" ? (await mediaUrl(deps, poster, "medium", limits)).url : null;
        return {
          id: asset.id,
          kind: asset.kind,
          width: variant?.width ?? asset.width,
          height: variant?.height ?? asset.height,
          url,
          expiresAt,
          posterUrl,
        };
      }),
  );
  return {
    ...base,
    locked: false,
    title: post.title,
    bodyHtml: post.bodyHtml,
    media,
    preview: null,
  };
}

export async function listCreatorPosts(
  deps: AccessDeps,
  viewer: Viewer,
  handle: string,
  before?: string,
): Promise<{ posts: PublicPost[]; nextBefore: string | null }> {
  const creator = await deps.prisma.creatorProfile.findFirst({
    where: { handle: handle.toLowerCase(), ...creatorVisibleTo(viewer) },
    select: { id: true, userId: true },
  });
  if (!creator) throw new NotFoundError();
  const rows = await deps.prisma.post.findMany({
    where: {
      ...publishedWhere(viewer),
      creatorId: creator.id,
      ...(before ? { publishedAt: { lt: new Date(before) } } : {}),
    },
    include: publicPostInclude,
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
  });
  const page = rows.slice(0, PAGE_SIZE);
  const [limits, access] = await Promise.all([
    getMediaLimits(deps.prisma),
    resolveViewerAccess(deps.prisma, viewer, creator),
  ]);
  const last = page[page.length - 1];
  return {
    posts: await Promise.all(page.map((post) => toPublicPost(deps, access, post, limits))),
    nextBefore:
      rows.length > PAGE_SIZE && last?.publishedAt ? last.publishedAt.toISOString() : null,
  };
}

async function loadPublishedPost(db: Db, postId: string, viewer: Viewer): Promise<PublicPostRow> {
  const post = await db.post.findFirst({
    where: { id: postId, ...publishedWhere(viewer) },
    include: publicPostInclude,
  });
  // Rascunho, agendado, arquivado, removido ou apagado: 404 para todos.
  if (!post) throw new NotFoundError();
  return post;
}

export async function getPublicPost(
  deps: AccessDeps,
  viewer: Viewer,
  postId: string,
): Promise<PublicPost> {
  const post = await loadPublishedPost(deps.prisma, postId, viewer);
  const access = await resolveViewerAccess(deps.prisma, viewer, post.creator);
  return toPublicPost(deps, access, post, await getMediaLimits(deps.prisma));
}

/**
 * URL de um arquivo de post. Sem direito de acesso: 403, mesmo conhecendo os ids. A URL
 * emitida é assinada e curta (bucket privado, §7.3).
 */
export async function postMediaUrl(
  deps: AccessDeps,
  viewer: Viewer,
  postId: string,
  mediaId: string,
  variant: MediaVariant,
) {
  const post = await loadPublishedPost(deps.prisma, postId, viewer);
  const item = post.media.find(({ media }) => media.id === mediaId);
  if (!item) throw new NotFoundError();
  const access = await resolveViewerAccess(deps.prisma, viewer, post.creator);
  if (!canViewPost(access, post)) throw new ForbiddenError("content_locked");
  if (item.media.status !== "READY") throw new ConflictError();
  return mediaUrl(deps, item.media, variant);
}
