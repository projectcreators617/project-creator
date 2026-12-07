import { createHash, timingSafeEqual } from "node:crypto";
import { SITE_AUTH_HEADER } from "@pc/contracts";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { ForbiddenError } from "../errors.js";

/**
 * Rotas que não passam pelo site e por isso ficam fora da exigência do segredo:
 * - /health e /ready: o monitor externo chama a API direto e não recebe dado nenhum;
 * - /v1/webhooks/: o provedor chama direto; cada webhook prova a origem com a própria
 *   assinatura (payments) e o proxy do site não repassa esses cabeçalhos.
 */
export function isSiteAuthExempt(url: string): boolean {
  const path = url.split("?")[0] ?? "";
  return path === "/health" || path === "/ready" || path.startsWith("/v1/webhooks/");
}

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Comparação em tempo constante (o resumo iguala os tamanhos). */
export function siteSecretMatches(expected: string, received: unknown): boolean {
  if (typeof received !== "string" || received.length === 0) return false;
  return timingSafeEqual(digest(expected), digest(received));
}

/** Primeiro endereço do x-forwarded-for, que o site escreve sozinho (ver o proxy do site). */
function forwardedClientIp(request: FastifyRequest): string | undefined {
  const header = request.headers["x-forwarded-for"];
  const value = Array.isArray(header) ? header[0] : header;
  const first = value?.split(",")[0]?.trim();
  return first || undefined;
}

/**
 * Segredo compartilhado entre o site e a API (ADR 0036). Para quando a API tem endereço
 * público (site e API em provedores diferentes) e `TRUST_PROXY` por IP não serve, porque a
 * hospedagem do site sai por endereços que mudam.
 *
 * - Sem o segredo certo, a API responde 403 antes de qualquer outro trabalho.
 * - Com o segredo certo, o IP do visitante passa a ser o primeiro do x-forwarded-for: o site
 *   monta esse cabeçalho do zero a partir de CLIENT_IP_HEADER, e a hospedagem da API só
 *   acrescenta endereços depois dele. Quem não tem o segredo não chega até aqui.
 *
 * Registre antes do limite de requisições: o limite por IP precisa ver o IP já corrigido.
 */
export function registerSiteAuth(app: FastifyInstance, secret: string): void {
  app.addHook("onRequest", async (request) => {
    if (isSiteAuthExempt(request.url)) return;
    if (!siteSecretMatches(secret, request.headers[SITE_AUTH_HEADER])) {
      throw new ForbiddenError();
    }
    const ip = forwardedClientIp(request);
    if (ip) {
      // `ip` é um getter do Fastify; a propriedade própria tem prioridade sobre ele.
      Object.defineProperty(request, "ip", { value: ip, configurable: true });
    }
  });
}
