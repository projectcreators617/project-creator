import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@pc/contracts";
import { COMMON_PASSWORDS } from "./common-passwords.data.js";

/**
 * Regras de senha nova (PRODUCT_SPEC §6.2). O tamanho também é validado no frontend;
 * a checagem de senhas comuns só existe aqui (a lista não vai para o navegador).
 */
export const PASSWORD_POLICY_MESSAGES = {
  tooShort: `A senha precisa ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`,
  tooLong: `A senha pode ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`,
  common: "Essa senha é muito comum e fácil de adivinhar. Escolha outra.",
  tooRepetitive: "A senha tem poucos caracteres diferentes. Escolha outra.",
  containsPersonalData: "A senha não pode conter seu e-mail ou seu nome.",
} as const;

export type PasswordProblem = keyof typeof PASSWORD_POLICY_MESSAGES;

const MIN_DISTINCT_CHARS = 4;
const MIN_BASE_WORD_LENGTH = 4;

/** "Flamengo2024!" -> "flamengo": palavra comum + números/símbolos no fim ou no início. */
function baseWord(password: string): string {
  return password
    .toLowerCase()
    .replace(/[\d\W_]+$/u, "")
    .replace(/^[\d\W_]+/u, "");
}

export function checkPassword(
  password: string,
  personal: { email?: string; displayName?: string } = {},
): PasswordProblem | null {
  if (password.length < PASSWORD_MIN_LENGTH) return "tooShort";
  if (password.length > PASSWORD_MAX_LENGTH) return "tooLong";

  const lower = password.toLowerCase();
  if (new Set(lower).size < MIN_DISTINCT_CHARS) return "tooRepetitive";
  if (COMMON_PASSWORDS.has(lower)) return "common";
  const base = baseWord(password);
  if (base.length >= MIN_BASE_WORD_LENGTH && base !== lower && COMMON_PASSWORDS.has(base)) {
    return "common";
  }

  const emailLocal = personal.email?.split("@")[0]?.toLowerCase();
  if (emailLocal && emailLocal.length >= MIN_BASE_WORD_LENGTH && lower.includes(emailLocal)) {
    return "containsPersonalData";
  }
  const nameParts = (personal.displayName ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter((part) => part.length >= MIN_BASE_WORD_LENGTH);
  if (nameParts.some((part) => lower.includes(part))) return "containsPersonalData";

  return null;
}
