/**
 * Contratos de autenticação compartilhados entre API e frontend (PRODUCT_SPEC §2.1, §6).
 * Mensagens de validação em pt-BR, centralizadas aqui.
 */
import { z } from "zod";

export const MIN_AGE_YEARS = 18; // D04 (CONFIRMADA)
export const PASSWORD_MIN_LENGTH = 10; // §6.2
/** Limite superior evita custo excessivo de hash (negação de serviço). */
export const PASSWORD_MAX_LENGTH = 128;

export const AUTH_MESSAGES = {
  emailInvalid: "Informe um e-mail válido.",
  passwordTooShort: `A senha precisa ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`,
  passwordTooLong: `A senha pode ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`,
  passwordRequired: "Informe a senha.",
  displayNameRequired: "Informe seu nome.",
  displayNameTooLong: "O nome pode ter no máximo 80 caracteres.",
  birthDateInvalid: "Informe uma data de nascimento válida.",
  underage: `É preciso ter ${MIN_AGE_YEARS} anos ou mais para usar a plataforma.`,
  acceptTermsRequired: "É preciso aceitar os Termos de Uso e a Política de Privacidade.",
  declareAdultRequired: `É preciso declarar que você tem ${MIN_AGE_YEARS} anos ou mais.`,
  tokenRequired: "Link inválido.",
  currentPasswordRequired: "Informe sua senha atual.",
} as const;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, AUTH_MESSAGES.emailInvalid)
  .pipe(z.email(AUTH_MESSAGES.emailInvalid));

export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, AUTH_MESSAGES.passwordTooShort)
  .max(PASSWORD_MAX_LENGTH, AUTH_MESSAGES.passwordTooLong);

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, AUTH_MESSAGES.displayNameRequired)
  .max(80, AUTH_MESSAGES.displayNameTooLong);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Data no formato AAAA-MM-DD que existe no calendário. */
export const birthDateSchema = z
  .string()
  .regex(ISO_DATE, AUTH_MESSAGES.birthDateInvalid)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  }, AUTH_MESSAGES.birthDateInvalid);

/**
 * Idade completa em anos numa data de referência (ambas AAAA-MM-DD).
 * Quem nasceu em 29/02 completa anos em 01/03 nos anos não bissextos.
 */
export function ageOn(birthDate: string, referenceDate: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number) as [number, number, number];
  const [ry, rm, rd] = referenceDate.split("-").map(Number) as [number, number, number];
  let age = ry - by;
  if (rm < bm || (rm === bm && rd < bd)) age -= 1;
  return age;
}

export const registerRequestSchema = z.object({
  displayName: displayNameSchema,
  email: emailSchema,
  password: newPasswordSchema,
  birthDate: birthDateSchema,
  acceptTerms: z.literal(true, AUTH_MESSAGES.acceptTermsRequired),
  declareAdult: z.literal(true, AUTH_MESSAGES.declareAdultRequired),
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z.object({
  email: emailSchema,
  // Sem regra de tamanho mínimo no login: a regra vale para senhas novas.
  password: z.string().min(1, AUTH_MESSAGES.passwordRequired).max(PASSWORD_MAX_LENGTH),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const tokenRequestSchema = z.object({
  token: z.string().min(20, AUTH_MESSAGES.tokenRequired).max(200, AUTH_MESSAGES.tokenRequired),
});

export const emailOnlyRequestSchema = z.object({ email: emailSchema });

/** Senha atual: sem regra de força (vale a que a pessoa já tem). */
const currentPasswordSchema = z
  .string()
  .min(1, AUTH_MESSAGES.currentPasswordRequired)
  .max(PASSWORD_MAX_LENGTH);

export const resetPasswordRequestSchema = z.object({
  token: tokenRequestSchema.shape.token,
  password: newPasswordSchema,
});
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;

export const changePasswordRequestSchema = z.object({
  currentPassword: currentPasswordSchema,
  newPassword: newPasswordSchema,
});
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

export const changeEmailRequestSchema = z.object({
  newEmail: emailSchema,
  currentPassword: currentPasswordSchema,
});
export type ChangeEmailRequest = z.infer<typeof changeEmailRequestSchema>;

export const roleSchema = z.enum(["USER", "CREATOR", "ADMIN", "SUPER_ADMIN"]);

export const currentUserSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  role: roleSchema,
});

export const sessionResponseSchema = z.object({
  user: currentUserSchema,
  /** Enviar no cabeçalho X-CSRF-Token em toda requisição que altera estado. */
  csrfToken: z.string(),
});
export type SessionResponse = z.infer<typeof sessionResponseSchema>;

export const activeSessionSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
  /** Descrição curta do navegador/sistema, quando disponível. */
  device: z.string().nullable(),
  current: z.boolean(),
});
export const activeSessionsResponseSchema = z.object({ sessions: z.array(activeSessionSchema) });
export type ActiveSession = z.infer<typeof activeSessionSchema>;

export const messageResponseSchema = z.object({ message: z.string() });
