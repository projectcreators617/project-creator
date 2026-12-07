import { headers } from "next/headers";
import { addSiteAuth, serverConfig } from "@/lib/server-config";

/**
 * Leitura de dados públicos da API durante a renderização no servidor (páginas
 * indexáveis, como /@handle). Sem cookie: só o que qualquer visitante pode ver.
 * Devolve null em 404; outros erros sobem para a página de erro.
 */
export async function fetchPublic<T>(path: string): Promise<T | null> {
  const { API_INTERNAL_URL, CLIENT_IP_HEADER } = serverConfig();
  const requestHeaders = new Headers({ accept: "application/json" });
  // Mesmo critério do proxy (/api/v1): o IP do visitante só vem do cabeçalho da borda.
  if (CLIENT_IP_HEADER) {
    const ip = (await headers()).get(CLIENT_IP_HEADER)?.split(",")[0]?.trim();
    if (ip) requestHeaders.set("x-forwarded-for", ip);
  }
  const response = await fetch(new URL(`/v1${path}`, API_INTERNAL_URL), {
    headers: addSiteAuth(requestHeaders),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`API respondeu ${response.status} para ${path}.`);
  return (await response.json()) as T;
}
