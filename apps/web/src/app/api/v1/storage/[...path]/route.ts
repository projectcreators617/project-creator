import type { NextRequest } from "next/server";
import { addSiteAuth, serverConfig } from "@/lib/server-config";

/**
 * Repasse do armazenamento LOCAL (desenvolvimento e testes; D63). Diferente do proxy geral
 * da API, transmite o corpo em fluxo (arquivos de até 1 GB) e mantém os cabeçalhos de
 * intervalo de bytes (avançar vídeo). Em staging/produção os arquivos vão direto ao R2 e
 * esta rota não existe (404).
 */
export const dynamic = "force-dynamic";

const REQUEST_HEADERS = ["content-type", "content-length", "origin", "range"] as const;
const RESPONSE_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "cache-control",
  "x-content-type-options",
  "x-request-id",
] as const;

async function forward(request: NextRequest): Promise<Response> {
  const { APP_ENV, API_INTERNAL_URL } = serverConfig();
  if (APP_ENV !== "local" && APP_ENV !== "test") return new Response(null, { status: 404 });

  const path = request.nextUrl.pathname.replace(/^\/api\/v1/, "");
  const target = new URL(`/v1${path}`, API_INTERNAL_URL);
  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  addSiteAuth(headers);

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      ...(request.method === "PUT" && request.body
        ? { body: request.body, duplex: "half" as const }
        : {}),
      redirect: "manual",
      cache: "no-store",
    });
  } catch {
    return new Response(null, { status: 503 });
  }
  const responseHeaders = new Headers();
  for (const name of RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) responseHeaders.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export const GET = forward;
export const PUT = forward;
