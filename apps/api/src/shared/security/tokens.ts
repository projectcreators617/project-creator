import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Tokens de uso único (verificação de e-mail, recuperação de senha, sessão).
 * 32 bytes aleatórios (256 bits): entropia alta o bastante para guardar só o SHA-256, sem salt.
 */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Hash armazenado no banco. O token em si nunca é persistido. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Comparação em tempo constante (evita ataques de tempo). */
export function constantTimeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
