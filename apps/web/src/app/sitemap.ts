import type { MetadataRoute } from "next";
import type { SitemapResponse } from "@pc/contracts";
import { fetchPublic } from "@/lib/server-api";
import { absoluteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** Páginas que fazem sentido em buscadores. Nunca entram posts nem nada exclusivo (§8). */
const STATIC_PATHS = ["/", "/explorar", "/termos", "/privacidade", "/politica-de-conteudo"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const data = await fetchPublic<SitemapResponse>("/sitemap");
  return [
    ...STATIC_PATHS.map((path) => ({ url: absoluteUrl(path) })),
    ...(data?.categories ?? []).map((category) => ({
      url: absoluteUrl(`/categorias/${category.slug}`),
    })),
    ...(data?.creators ?? []).map((creator) => ({
      url: absoluteUrl(`/@${creator.handle}`),
      lastModified: creator.updatedAt,
    })),
  ];
}
