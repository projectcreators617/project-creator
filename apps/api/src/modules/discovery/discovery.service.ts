/**
 * Descoberta de criadores (PRODUCT_SPEC §8). Só aparece quem é encontrável: perfil ativo,
 * identidade verificada e conta ativa. A busca usa os índices da migration
 * 20261206120000_creator_search (full-text em português sem acentos + trigramas).
 */
import {
  DISCOVERY_PAGE_SIZE,
  type Category,
  type CreatorCard,
  type DiscoveryResponse,
  type DiscoverySort,
  type SitemapResponse,
} from "@pc/contracts";
import { Prisma } from "@pc/db";
import type { StorageProvider } from "../../providers/storage/index.js";
import type { Db } from "../../shared/db.js";
import { NotFoundError } from "../../shared/errors.js";
import { imageUrl } from "../creators/profile.service.js";

const BIO_EXCERPT_MAX = 160;
const SITEMAP_MAX = 50_000;

export interface DiscoveryDeps {
  prisma: Db;
  storage: StorageProvider;
}

/** Condição de quem aparece na descoberta (§8: suspenso ou KYC pendente não aparece). */
const DISCOVERABLE = Prisma.sql`
  cp.status = 'ACTIVE' AND cp."kycApprovedAt" IS NOT NULL
  AND u.status = 'ACTIVE' AND u."deletedAt" IS NULL`;

/** Texto da busca sem "@" do começo: quem procura "@ana" procura o handle "ana". */
function normalizeQuery(q: string): string {
  return q.replace(/^@+/, "").trim();
}

function excerpt(bio: string | null): string | null {
  if (!bio) return null;
  const flat = bio.replace(/\s+/g, " ").trim();
  return flat.length <= BIO_EXCERPT_MAX ? flat : `${flat.slice(0, BIO_EXCERPT_MAX - 1).trimEnd()}…`;
}

export const creatorCardInclude = {
  avatar: true,
  categories: { include: { category: true } },
} satisfies Prisma.CreatorProfileInclude;

type CardRow = Prisma.CreatorProfileGetPayload<{ include: typeof creatorCardInclude }>;

/** Cartão público do criador (descoberta e favoritos). */
export function toCreatorCard(storage: StorageProvider, row: CardRow): CreatorCard {
  return {
    handle: row.handle,
    publicName: row.publicName,
    bioExcerpt: excerpt(row.bio),
    avatarUrl: imageUrl(storage, row.avatar, "thumb"),
    categories: row.categories
      .filter(({ category }) => category.active)
      .sort((a, b) => a.category.sortOrder - b.category.sortOrder)
      .map(({ category }) => ({ slug: category.slug, name: category.name })),
  };
}

export async function searchCreators(
  deps: DiscoveryDeps,
  input: {
    q?: string | undefined;
    category?: string | undefined;
    sort?: DiscoverySort | undefined;
    page: number;
  },
): Promise<DiscoveryResponse> {
  const q = input.q ? normalizeQuery(input.q) : "";
  const sort: DiscoverySort = q && input.sort !== "newest" ? "relevance" : "newest";
  const offset = (input.page - 1) * DISCOVERY_PAGE_SIZE;

  const categoryFilter = input.category
    ? Prisma.sql`AND EXISTS (
        SELECT 1 FROM "CreatorCategory" cc JOIN "Category" c ON c.id = cc."categoryId"
        WHERE cc."creatorId" = cp.id AND c.active AND c.slug = ${input.category})`
    : Prisma.empty;

  // Mesmo texto normalizado do índice: minúsculas e sem acentos.
  const document = Prisma.sql`public.pc_creator_search_document(cp."publicName", cp.handle, cp.bio)`;
  const name = Prisma.sql`public.pc_unaccent(lower(cp."publicName"))`;
  const match = q
    ? Prisma.sql`AND (
        ${document} @@ input.tsq
        OR input.raw <% ${name}
        OR input.raw <% cp.handle
        OR EXISTS (
          SELECT 1 FROM "CreatorCategory" cc JOIN "Category" c ON c.id = cc."categoryId"
          WHERE cc."creatorId" = cp.id AND c.active
            AND (to_tsvector('portuguese', public.pc_unaccent(lower(c.name))) @@ input.tsq
                 OR input.raw <% public.pc_unaccent(lower(c.name)))))`
    : Prisma.empty;
  const order =
    sort === "relevance"
      ? Prisma.sql`ts_rank(${document}, input.tsq)
          + word_similarity(input.raw, ${name}) + word_similarity(input.raw, cp.handle) DESC,
          cp."createdAt" DESC, cp.id`
      : Prisma.sql`cp."createdAt" DESC, cp.id`;

  const rows = await deps.prisma.$queryRaw<{ id: string }[]>`
    WITH input AS (
      SELECT public.pc_unaccent(lower(${q})) AS raw,
             websearch_to_tsquery('portuguese', public.pc_unaccent(lower(${q}))) AS tsq
    )
    SELECT cp.id::text AS id
    FROM "CreatorProfile" cp
    JOIN "User" u ON u.id = cp."userId"
    CROSS JOIN input
    WHERE ${DISCOVERABLE} ${categoryFilter} ${match}
    ORDER BY ${order}
    LIMIT ${DISCOVERY_PAGE_SIZE + 1} OFFSET ${offset}`;

  const hasMore = rows.length > DISCOVERY_PAGE_SIZE;
  const ids = rows.slice(0, DISCOVERY_PAGE_SIZE).map((row) => row.id);
  const profiles = await deps.prisma.creatorProfile.findMany({
    where: { id: { in: ids } },
    include: creatorCardInclude,
  });
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  const creators: CreatorCard[] = ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [toCreatorCard(deps.storage, row)] : [];
  });
  return { creators, page: input.page, hasMore, sort };
}

export async function getCategory(db: Db, slug: string): Promise<Category> {
  const category = await db.category.findFirst({
    where: { slug, active: true },
    select: { slug: true, name: true },
  });
  if (!category) throw new NotFoundError();
  return category;
}

/** Endereços para o sitemap: perfis encontráveis e categorias ativas, nada de posts. */
export async function sitemapEntries(db: Db): Promise<SitemapResponse> {
  const [creators, categories] = await Promise.all([
    db.creatorProfile.findMany({
      where: {
        status: "ACTIVE",
        kycApprovedAt: { not: null },
        user: { status: "ACTIVE", deletedAt: null },
      },
      select: { handle: true, updatedAt: true },
      orderBy: { createdAt: "asc" },
      take: SITEMAP_MAX,
    }),
    db.category.findMany({
      where: { active: true },
      select: { slug: true },
      orderBy: [{ sortOrder: "asc" }, { slug: "asc" }],
    }),
  ]);
  return {
    creators: creators.map((row) => ({
      handle: row.handle,
      updatedAt: row.updatedAt.toISOString(),
    })),
    categories,
  };
}
