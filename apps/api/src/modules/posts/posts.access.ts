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
import type { PostDeps } from "./posts.service.js";

const PAGE_SIZE = 20;

/**
 * Assinaturas entram na Fase 3 (§9). Até lá ninguém tem assinatura ativa: o conteúdo
 * exclusivo só é visto pelo próprio criador. Este é o único ponto a trocar.
 */
export interface SubscriptionAccess {
  hasActiveSubscription(db: Db, userId: string, creatorId: string): Promise<boolean>;
}

export const noSubscriptionsYet: SubscriptionAccess = {
  hasActiveSubscription: async () => false,
};

export interface AccessDeps extends PostDeps {
  subscriptions?: SubscriptionAccess;
}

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
} satisfies Prisma.PostInclude;

type PublicPostRow = Prisma.PostGetPayload<{ include: typeof publicPostInclude }>;

const publishedWhere = {
  status: "PUBLISHED",
  deletedAt: null,
  creator: visibleCreatorWhere,
} satisfies Prisma.PostWhereInput;

/** Direito de ver o conteúdo completo do post. */
export async function canViewPost(
  deps: AccessDeps,
  viewer: Viewer,
  post: Pick<PublicPostRow, "visibility" | "creator">,
): Promise<boolean> {
  if (post.visibility === "PUBLIC") return true;
  if (!viewer) return false;
  if (viewer === post.creator.userId) return true;
  const subscriptions = deps.subscriptions ?? noSubscriptionsYet;
  return subscriptions.hasActiveSubscription(deps.prisma, viewer, post.creator.id);
}

async function toPublicPost(
  deps: AccessDeps,
  viewer: Viewer,
  post: PublicPostRow,
  limits: MediaLimits,
): Promise<PublicPost> {
  const base = {
    id: post.id,
    // Publicado sempre tem data (CHECK no banco).
    publishedAt: (post.publishedAt ?? post.createdAt).toISOString(),
    visibility: post.visibility,
    rating: post.rating,
  };
  if (!(await canViewPost(deps, viewer, post))) {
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
    where: { handle: handle.toLowerCase(), ...visibleCreatorWhere },
    select: { id: true },
  });
  if (!creator) throw new NotFoundError();
  const rows = await deps.prisma.post.findMany({
    where: {
      ...publishedWhere,
      creatorId: creator.id,
      ...(before ? { publishedAt: { lt: new Date(before) } } : {}),
    },
    include: publicPostInclude,
    orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
  });
  const page = rows.slice(0, PAGE_SIZE);
  const limits = await getMediaLimits(deps.prisma);
  const last = page[page.length - 1];
  return {
    posts: await Promise.all(page.map((post) => toPublicPost(deps, viewer, post, limits))),
    nextBefore:
      rows.length > PAGE_SIZE && last?.publishedAt ? last.publishedAt.toISOString() : null,
  };
}

async function loadPublishedPost(db: Db, postId: string): Promise<PublicPostRow> {
  const post = await db.post.findFirst({
    where: { id: postId, ...publishedWhere },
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
  const post = await loadPublishedPost(deps.prisma, postId);
  return toPublicPost(deps, viewer, post, await getMediaLimits(deps.prisma));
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
  const post = await loadPublishedPost(deps.prisma, postId);
  const item = post.media.find(({ media }) => media.id === mediaId);
  if (!item) throw new NotFoundError();
  if (!(await canViewPost(deps, viewer, post))) throw new ForbiddenError("content_locked");
  if (item.media.status !== "READY") throw new ConflictError();
  return mediaUrl(deps, item.media, variant);
}
