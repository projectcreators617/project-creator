/**
 * Endereços da descoberta. Os parâmetros da página ficam em português (?q, categoria,
 * ordem, pagina) e são convertidos para a API; valor inválido vira o padrão em vez de erro,
 * porque endereços chegam de qualquer lugar (links antigos, buscadores).
 */
import { DISCOVERY_MAX_PAGE, SEARCH_QUERY_MAX, type DiscoverySort } from "@pc/contracts";

export type SearchParams = Record<string, string | string[] | undefined>;

export interface DiscoveryParams {
  q: string;
  category: string | null;
  sort: DiscoverySort | null;
  page: number;
}

const SORT_FROM_PARAM: Record<string, DiscoverySort> = { relevancia: "relevance", novos: "newest" };
export const SORT_TO_PARAM: Record<DiscoverySort, string> = {
  relevance: "relevancia",
  newest: "novos",
};

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export function parseDiscoveryParams(params: SearchParams): DiscoveryParams {
  const q = first(params.q).trim().slice(0, SEARCH_QUERY_MAX);
  const category = first(params.categoria);
  const page = Number.parseInt(first(params.pagina), 10);
  return {
    q,
    category: /^[a-z0-9-]{1,60}$/.test(category) ? category : null,
    sort: SORT_FROM_PARAM[first(params.ordem)] ?? null,
    page: Number.isInteger(page) && page >= 1 && page <= DISCOVERY_MAX_PAGE ? page : 1,
  };
}

/** Caminho da API (/creators?...) para os parâmetros já validados. */
export function discoveryApiPath(params: DiscoveryParams): string {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.category) query.set("category", params.category);
  if (params.sort) query.set("sort", params.sort);
  if (params.page > 1) query.set("page", String(params.page));
  const text = query.toString();
  return text ? `/creators?${text}` : "/creators";
}

/** Endereço do site para outra página da mesma busca. */
export function discoveryHref(base: string, params: DiscoveryParams, page: number): string {
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.category && !base.startsWith("/categorias/")) query.set("categoria", params.category);
  if (params.sort) query.set("ordem", SORT_TO_PARAM[params.sort]);
  if (page > 1) query.set("pagina", String(page));
  const text = query.toString();
  return text ? `${base}?${text}` : base;
}
