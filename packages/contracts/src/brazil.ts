/**
 * Validações brasileiras (PRODUCT_SPEC §10.11): CPF, CNPJ (numérico e alfanumérico),
 * chave Pix e telefone em E.164. Funções puras, usadas na API e no site.
 */

const onlyDigits = (value: string) => value.replace(/\D/g, "");

/** Todos os caracteres iguais (ex.: 111.111.111-11) passam no cálculo, mas não são válidos. */
const allSame = (value: string) => /^(.)\1*$/.test(value);

/** Dígito do módulo 11 com pesos dados; resto 0 ou 1 vira 0. */
function mod11(values: number[], weights: number[]): number {
  const sum = values.reduce((total, value, index) => total + value * (weights[index] ?? 0), 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}

export function normalizeCpf(value: string): string {
  return onlyDigits(value);
}

export function isValidCpf(value: string): boolean {
  const cpf = normalizeCpf(value);
  if (!/^\d{11}$/.test(value.replace(/[.\-\s]/g, "")) || cpf.length !== 11 || allSame(cpf)) {
    return false;
  }
  const digits = [...cpf].map(Number);
  const first = mod11(digits.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = mod11(digits.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return first === digits[9] && second === digits[10];
}

/** CNPJ sem pontuação e em maiúsculas (aceita o formato alfanumérico de julho de 2026). */
export function normalizeCnpj(value: string): string {
  return value.replace(/[.\-/\s]/g, "").toUpperCase();
}

const CNPJ_WEIGHTS_1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const CNPJ_WEIGHTS_2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

/**
 * CNPJ numérico ou alfanumérico: 12 caracteres [A-Z0-9] e 2 dígitos verificadores. Cada
 * caractere vale o código ASCII menos 48 (dígitos mantêm o valor; A = 17), regra publicada
 * pela Receita Federal (manual de cálculo do DV do CNPJ alfanumérico).
 */
export function isValidCnpj(value: string): boolean {
  if (/[^0-9A-Za-z.\-/\s]/.test(value)) return false;
  const cnpj = normalizeCnpj(value);
  if (!/^[A-Z0-9]{12}\d{2}$/.test(cnpj) || allSame(cnpj)) return false;
  const values = [...cnpj].map((char) => char.charCodeAt(0) - 48);
  const first = mod11(values.slice(0, 12), CNPJ_WEIGHTS_1);
  const second = mod11([...values.slice(0, 12), first], CNPJ_WEIGHTS_2);
  return first === values[12] && second === values[13];
}

/** "***.456.789-**": mostra só o meio, para conferência sem expor o documento. */
export function maskCpf(value: string): string {
  const cpf = normalizeCpf(value);
  if (cpf.length !== 11) return "***.***.***-**";
  return `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`;
}

/** "**.345.678/0001-**". */
export function maskCnpj(value: string): string {
  const cnpj = normalizeCnpj(value);
  if (cnpj.length !== 14) return "**.***.***/****-**";
  return `**.${cnpj.slice(2, 5)}.${cnpj.slice(5, 8)}/${cnpj.slice(8, 12)}-**`;
}

/**
 * Telefone brasileiro em E.164 (+55 + DDD + número). Aceita fixo (8 dígitos) e celular
 * (9 dígitos começando por 9). Devolve null se não for um telefone válido.
 */
export function normalizeBrPhone(value: string): string | null {
  if (/[^\d+()\-\s]/.test(value)) return null;
  let digits = onlyDigits(value);
  if (value.trim().startsWith("+")) {
    if (!digits.startsWith("55")) return null;
    digits = digits.slice(2);
  } else if (digits.length === 12 || digits.length === 13) {
    if (!digits.startsWith("55")) return null;
    digits = digits.slice(2);
  }
  const ddd = Number(digits.slice(0, 2));
  const number = digits.slice(2);
  if (ddd < 11 || ddd > 99 || digits[1] === "0") return null;
  const mobile = number.length === 9 && number.startsWith("9");
  const landline = number.length === 8 && /^[2-5]/.test(number);
  if (!mobile && !landline) return null;
  return `+55${digits}`;
}

export const PIX_KEY_TYPES = ["CPF", "CNPJ", "EMAIL", "PHONE", "EVP"] as const;
export type PixKeyType = (typeof PIX_KEY_TYPES)[number];

export const PIX_KEY_TYPE_LABELS: Record<PixKeyType, string> = {
  CPF: "CPF",
  CNPJ: "CNPJ",
  EMAIL: "E-mail",
  PHONE: "Celular",
  EVP: "Chave aleatória",
};

/** Limite de tamanho de e-mail como chave Pix (regulamento do DICT). */
const PIX_EMAIL_MAX = 77;
const EVP = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Valida e normaliza a chave Pix do tipo informado. Devolve a forma canônica (CPF e CNPJ
 * sem pontuação, e-mail em minúsculas, telefone em E.164, chave aleatória em minúsculas) ou
 * null se a chave não for válida para o tipo.
 */
export function normalizePixKey(type: PixKeyType, value: string): string | null {
  const raw = value.trim();
  switch (type) {
    case "CPF":
      return isValidCpf(raw) ? normalizeCpf(raw) : null;
    case "CNPJ":
      return isValidCnpj(raw) ? normalizeCnpj(raw) : null;
    case "EMAIL": {
      const email = raw.toLowerCase();
      return email.length <= PIX_EMAIL_MAX && EMAIL.test(email) ? email : null;
    }
    case "PHONE": {
      const phone = normalizeBrPhone(raw);
      // Chave de celular: só número móvel.
      return phone && phone.length === 14 ? phone : null;
    }
    case "EVP": {
      const evp = raw.toLowerCase();
      return EVP.test(evp) ? evp : null;
    }
  }
}
