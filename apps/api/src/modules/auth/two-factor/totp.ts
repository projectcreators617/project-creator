import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { hashToken } from "../../../shared/security/tokens.js";

/**
 * TOTP (RFC 6238, sobre HOTP da RFC 4226): HMAC-SHA1, 6 dígitos, passo de 30 s.
 * São os parâmetros que os aplicativos autenticadores aceitam por padrão.
 * Implementado com node:crypto e validado com os vetores de teste da RFC 6238.
 */
export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;
/** Aceita o passo anterior e o seguinte (relógio do celular adiantado/atrasado até 30 s). */
export const TOTP_WINDOW = 1;
const SECRET_BYTES = 20; // 160 bits, recomendado pela RFC 4226.

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error("Base32 inválido.");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(SECRET_BYTES));
}

export function timeStepAt(date: Date): number {
  return Math.floor(date.getTime() / 1000 / TOTP_PERIOD_SECONDS);
}

/** HOTP (RFC 4226 §5.3) com truncamento dinâmico. */
export function hotp(secret: Buffer, counter: number, digits = TOTP_DIGITS): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", secret).update(message).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** digits).padStart(digits, "0");
}

export function totpAt(secretBase32: string, date: Date, digits = TOTP_DIGITS): string {
  return hotp(base32Decode(secretBase32), timeStepAt(date), digits);
}

/**
 * Confere o código e devolve o passo de tempo que bateu (para impedir reutilização),
 * ou null. Só aceita passos maiores que `lastUsedTimeStep`.
 */
export function verifyTotp(
  secretBase32: string,
  code: string,
  now: Date,
  lastUsedTimeStep: number | null,
): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const secret = base32Decode(secretBase32);
  const current = timeStepAt(now);
  for (let step = current - TOTP_WINDOW; step <= current + TOTP_WINDOW; step += 1) {
    if (lastUsedTimeStep !== null && step <= lastUsedTimeStep) continue;
    const expected = Buffer.from(hotp(secret, step));
    if (timingSafeEqual(expected, Buffer.from(code))) return step;
  }
  return null;
}

/** URI que os aplicativos autenticadores leem do QR Code (formato "otpauth://"). */
export function otpauthUri(input: { issuer: string; account: string; secret: string }): string {
  const label = `${encodeURIComponent(input.issuer)}:${encodeURIComponent(input.account)}`;
  const params = new URLSearchParams({
    secret: input.secret,
    issuer: input.issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

// ---- Códigos de recuperação ----

export const RECOVERY_CODE_COUNT = 10;
/** Sem 0/O, 1/l/i: fáceis de copiar à mão. */
const RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** Formato "xxxxx-xxxxx" (10 caracteres de 31 símbolos ≈ 49 bits). */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    const chars = Array.from(
      { length: 10 },
      () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)],
    ).join("");
    return `${chars.slice(0, 5)}-${chars.slice(5)}`;
  });
}

/** Aceita maiúsculas, espaços e com ou sem hífen. */
export function normalizeRecoveryCode(code: string): string {
  return code.toLowerCase().replace(/[\s-]/g, "");
}

/** Códigos têm alta entropia: SHA-256 basta (mesmo critério dos tokens de link). */
export function hashRecoveryCode(code: string): string {
  return hashToken(`recovery:${normalizeRecoveryCode(code)}`);
}

export function looksLikeTotp(code: string): boolean {
  return /^\d{6}$/.test(code.replace(/\s/g, ""));
}
