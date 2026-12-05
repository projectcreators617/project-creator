/**
 * Tokens assinados das URLs do armazenamento local (o equivalente às URLs pré-assinadas
 * do R2). HMAC-SHA256 com chave própria derivada do CSRF_SECRET (separação de domínio:
 * um token de armazenamento nunca vale como token CSRF, e vice-versa).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const payloadSchema = z.object({
  op: z.enum(["put", "get"]),
  b: z.enum(["PUBLIC", "PRIVATE"]),
  k: z.string().min(1).max(300),
  /** Expira em (segundos desde 1970). */
  exp: z.number().int(),
  /** Só envio: tipo exigido e tamanho máximo. */
  ct: z.string().optional(),
  max: z.number().int().positive().optional(),
});
export type StorageTokenPayload = z.infer<typeof payloadSchema>;

export function storageSigningKey(csrfSecret: string): Buffer {
  return createHmac("sha256", csrfSecret).update("storage-local-v1").digest();
}

function sign(body: string, key: Buffer): string {
  return createHmac("sha256", key).update(body).digest("base64url");
}

export function createStorageToken(payload: StorageTokenPayload, key: Buffer): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body, key)}`;
}

/** Devolve o conteúdo se a assinatura confere e o token não expirou; senão, null. */
export function verifyStorageToken(
  token: string,
  key: Buffer,
  now = Date.now(),
): StorageTokenPayload | null {
  if (token.length > 2000) return null;
  const [body, signature, ...rest] = token.split(".");
  if (!body || !signature || rest.length > 0) return null;
  const expected = Buffer.from(sign(body, key));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const result = payloadSchema.safeParse(parsed);
  if (!result.success || result.data.exp * 1000 <= now) return null;
  return result.data;
}
