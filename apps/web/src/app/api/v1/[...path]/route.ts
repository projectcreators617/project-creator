import type { NextRequest } from "next/server";
import { addSiteAuth, serverConfig } from "@/lib/server-config";

/**
 * Proxy do navegador para a API: o site e a API ficam na MESMA origem para o navegador
 * (cookie de sessão de primeira parte, sem CORS). Repassa só os cabeçalhos necessários e
 * informa à API o IP real do visitante — que a API só aceita vindo deste servidor
 * (TRUST_PROXY). Ver docs/adr/0012.
 */
export const dynamic = "force-dynamic";

const REQUEST_HEADERS = [
  "accept",
  "content-type",
  "cookie",
  // Criações idempotentes (§10.8): sem ele, a API recusa a criação.
  "idempotency-key",
  "origin",
  "sec-fetch-site",
  "user-agent",
  "x-csrf-token",
  "x-request-id",
] as const;

const RESPONSE_HEADERS = [
  "content-type",
  "retry-after",
  "x-request-id",
  "cache-control",
  "idempotent-replayed",
] as const;

/** Corpo máximo repassado (a API aceita até 1 MB de JSON). */
const MAX_BODY_BYTES = 1_048_576;
const TIMEOUT_MS = 30_000;

/**
 * IP do visitante, só a partir do cabeçalho definido pela borda de hospedagem.
 * Sem CLIENT_IP_HEADER (apenas local/test) não repassa nada: o x-forwarded-for que chega
 * aqui pode ter sido escrito pelo próprio cliente (o Next.js mantém o que recebe), e a API
 * passa a usar o endereço da conexão, que localmente é a própria máquina.
 */
function clientIp(request: NextRequest): string | null {
  const { CLIENT_IP_HEADER } = serverConfig();
  if (!CLIENT_IP_HEADER) return null;
  return request.headers.get(CLIENT_IP_HEADER)?.split(",")[0]?.trim() || null;
}

function problem(status: number, code: string, title: string): Response {
  return Response.json(
    { type: `urn:problem:${code}`, title, status, code },
    { status, headers: { "content-type": "application/problem+json; charset=utf-8" } },
  );
}

async function forward(request: NextRequest): Promise<Response> {
  const { API_INTERNAL_URL } = serverConfig();
  const path = request.nextUrl.pathname.replace(/^\/api\/v1/, "");
  const target = new URL(`/v1${path}${request.nextUrl.search}`, API_INTERNAL_URL);

  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const ip = clientIp(request);
  if (ip) headers.set("x-forwarded-for", ip);
  addSiteAuth(headers);

  let body: ArrayBuffer | undefined;
  if (request.method !== "GET" && request.method !== "HEAD") {
    body = await request.arrayBuffer();
    if (body.byteLength > MAX_BODY_BYTES) {
      return problem(413, "payload_too_large", "O conteúdo enviado é grande demais.");
    }
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      ...(body ? { body } : {}),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    // API fora do ar ou lenta: resposta no mesmo formato de erro da API, sem detalhes internos.
    return problem(
      503,
      "service_unavailable",
      "O serviço está indisponível no momento. Tente novamente em instantes.",
    );
  }

  const responseHeaders = new Headers();
  for (const name of RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) responseHeaders.set(name, value);
  }
  for (const cookie of upstream.headers.getSetCookie())
    responseHeaders.append("set-cookie", cookie);

  return new Response(upstream.status === 204 ? null : upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
