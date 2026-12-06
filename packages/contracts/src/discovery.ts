/**
 * Descoberta de criadores (PRODUCT_SPEC §4.1 e §8). Só aparece quem está ativo e com a
 * identidade verificada. Filtro por preço e ordem por assinantes chegam com os planos
 * (Fase 3).
 */
import { z } from "zod";
import { categorySchema } from "#src/creators";

export const DISCOVERY_PAGE_SIZE = 24;
export const SEARCH_QUERY_MAX = 100;
/** Limite de páginas navegáveis: além disso, a pessoa refina a busca. */
export const DISCOVERY_MAX_PAGE = 50;

export const discoverySortSchema = z.enum(["relevance", "newest"]);
export type DiscoverySort = z.infer<typeof discoverySortSchema>;

export const discoveryQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(SEARCH_QUERY_MAX, `A busca pode ter até ${SEARCH_QUERY_MAX} caracteres.`)
    .optional()
    .transform((value) => value || undefined),
  category: z
    .string()
    .regex(/^[a-z0-9-]{1,60}$/)
    .optional(),
  /** Sem `q`, "relevância" vira "mais novos". */
  sort: discoverySortSchema.optional(),
  page: z.coerce.number().int().min(1).max(DISCOVERY_MAX_PAGE).default(1),
});
export type DiscoveryQuery = z.input<typeof discoveryQuerySchema>;

export const creatorCardSchema = z.object({
  handle: z.string(),
  publicName: z.string(),
  /** Começo da bio, para o cartão. */
  bioExcerpt: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  categories: z.array(categorySchema),
});
export type CreatorCard = z.infer<typeof creatorCardSchema>;

export const discoveryResponseSchema = z.object({
  creators: z.array(creatorCardSchema),
  page: z.number().int(),
  hasMore: z.boolean(),
  sort: discoverySortSchema,
});
export type DiscoveryResponse = z.infer<typeof discoveryResponseSchema>;

/** Endereços públicos para o sitemap: nunca inclui post nem nada exclusivo. */
export const sitemapResponseSchema = z.object({
  creators: z.array(z.object({ handle: z.string(), updatedAt: z.iso.datetime() })),
  categories: z.array(z.object({ slug: z.string() })),
});
export type SitemapResponse = z.infer<typeof sitemapResponseSchema>;
