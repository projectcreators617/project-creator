import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import type { Category, DiscoveryResponse } from "@pc/contracts";
import { ButtonLink } from "@/components/ds/button";
import { CreatorResults } from "@/components/discovery/creator-results";
import {
  discoveryApiPath,
  discoveryHref,
  parseDiscoveryParams,
  type SearchParams,
} from "@/lib/discovery";
import { fetchPublic } from "@/lib/server-api";
import { absoluteUrl, publicRobots } from "@/lib/seo";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.discovery;

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<SearchParams> };

const loadCategory = cache(async (slug: string) =>
  /^[a-z0-9-]{1,60}$/.test(slug)
    ? fetchPublic<Category>(`/categories/${encodeURIComponent(slug)}`)
    : null,
);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const category = await loadCategory((await params).slug);
  if (!category) return {};
  const { page } = parseDiscoveryParams(await searchParams);
  const path = `/categorias/${category.slug}${page > 1 ? `?pagina=${page}` : ""}`;
  return {
    title: t.categoryTitle(category.name),
    description: t.categoryDescription(category.name),
    alternates: { canonical: absoluteUrl(path) },
    robots: publicRobots(),
  };
}

/** Página de categoria: criadores encontráveis da categoria, mais novos primeiro. */
export default async function CategoryPage({ params, searchParams }: Props) {
  const category = await loadCategory((await params).slug);
  if (!category) notFound();
  // Só a página vem do endereço: busca por texto e ordem ficam em /explorar.
  const { page } = parseDiscoveryParams(await searchParams);
  const query = { q: "", category: category.slug, sort: null, page };
  const result = await fetchPublic<DiscoveryResponse>(discoveryApiPath(query));
  const base = `/categorias/${category.slug}`;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <p className="text-sm font-semibold tracking-wide text-brand uppercase">
          {t.categoryKicker}
        </p>
        <h1 className="font-display text-title-lg font-extrabold">{category.name}</h1>
        <p className="text-text-muted">{t.categoryDescription(category.name)}</p>
      </div>
      <div>
        <ButtonLink href={`/explorar?categoria=${category.slug}`} variant="secondary">
          {t.searchInCategory}
        </ButtonLink>
      </div>
      <CreatorResults
        creators={result?.creators ?? []}
        page={page}
        hasMore={result?.hasMore ?? false}
        hrefForPage={(next) => discoveryHref(base, query, next)}
        emptyTitle={t.emptyCategory}
      />
    </div>
  );
}
