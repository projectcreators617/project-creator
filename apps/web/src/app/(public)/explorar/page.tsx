import type { Metadata } from "next";
import type { Category, DiscoveryResponse } from "@pc/contracts";
import { Button } from "@/components/ds/button";
import { Input, Select } from "@/components/ds/form";
import { CreatorResults } from "@/components/discovery/creator-results";
import {
  discoveryApiPath,
  discoveryHref,
  parseDiscoveryParams,
  SORT_TO_PARAM,
  type SearchParams,
} from "@/lib/discovery";
import { fetchPublic } from "@/lib/server-api";
import { absoluteUrl, publicRobots } from "@/lib/seo";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.discovery;

type Props = { searchParams: Promise<SearchParams> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const params = parseDiscoveryParams(await searchParams);
  const filtered = Boolean(params.q || params.category || params.sort || params.page > 1);
  return {
    title: t.title,
    description: t.description,
    alternates: { canonical: absoluteUrl("/explorar") },
    // Resultado de busca não é página para buscadores; a página limpa é.
    robots: publicRobots({ index: !filtered }),
  };
}

/** Descoberta (PRODUCT_SPEC §4.1): busca, categoria e ordenação, tudo no servidor. */
export default async function ExplorePage({ searchParams }: Props) {
  const params = parseDiscoveryParams(await searchParams);
  const [result, categories] = await Promise.all([
    fetchPublic<DiscoveryResponse>(discoveryApiPath(params)),
    fetchPublic<{ categories: Category[] }>("/categories"),
  ]);
  const data = result ?? { creators: [], page: 1, hasMore: false, sort: "newest" as const };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-title-lg font-extrabold">{t.title}</h1>
        <p className="text-text-muted">{t.lead}</p>
      </div>

      <form
        action="/explorar"
        method="get"
        role="search"
        aria-label={t.searchLabel}
        className="grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end"
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor="busca-q" className="font-semibold">
            {t.query}
          </label>
          <Input
            id="busca-q"
            name="q"
            type="search"
            defaultValue={params.q}
            maxLength={100}
            placeholder={t.queryPlaceholder}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="busca-categoria" className="font-semibold">
            {t.category}
          </label>
          <Select id="busca-categoria" name="categoria" defaultValue={params.category ?? ""}>
            <option value="">{t.allCategories}</option>
            {(categories?.categories ?? []).map((category) => (
              <option key={category.slug} value={category.slug}>
                {category.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="busca-ordem" className="font-semibold">
            {t.sort}
          </label>
          <Select
            id="busca-ordem"
            name="ordem"
            defaultValue={params.sort ? SORT_TO_PARAM[params.sort] : ""}
          >
            <option value="">{t.sortDefault}</option>
            <option value="novos">{t.sortNewest}</option>
          </Select>
        </div>
        <Button type="submit">{t.submit}</Button>
      </form>

      <section aria-labelledby="resultados" className="flex flex-col gap-4">
        <h2 id="resultados" className="font-display text-title-sm font-bold">
          {params.q ? t.resultsFor(params.q) : t.allCreators}
        </h2>
        <CreatorResults
          creators={data.creators}
          page={params.page}
          hasMore={data.hasMore}
          hrefForPage={(page) => discoveryHref("/explorar", params, page)}
          emptyTitle={params.q ? t.emptyQuery : t.empty}
          emptyDescription={t.emptyHint}
        />
      </section>
    </div>
  );
}
