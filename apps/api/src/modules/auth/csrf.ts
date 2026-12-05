import { createHmac } from "node:crypto";
import { constantTimeEqual } from "../../shared/security/tokens.js";

/**
 * Token CSRF ligado à sessão: HMAC(segredo, id da sessão). Não precisa ser guardado;
 * a API o entrega em GET /v1/auth/session e o frontend o envia em X-CSRF-Token.
 * Complementa SameSite=Lax e a checagem de Origin (PRODUCT_SPEC §6.2, §13).
 */
export function csrfTokenFor(sessionId: string, secret: string): string {
  return createHmac("sha256", secret).update(`csrf:${sessionId}`).digest("base64url");
}

export function isValidCsrfToken(sessionId: string, token: unknown, secret: string): boolean {
  return typeof token === "string" && constantTimeEqual(token, csrfTokenFor(sessionId, secret));
}
