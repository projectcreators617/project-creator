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
  twoFactorCodeFormat: "Informe o código de 6 dígitos do aplicativo autenticador.",
  twoFactorCodeRequired: "Informe o código do aplicativo ou um código de recuperação.",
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

/** Campo opcional de formulário: vazio vale como "não mudar". */
const optionalField = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

/** Correção de dados pessoais pelo titular (§14): nome e data de nascimento, com a senha. */
export const updateProfileRequestSchema = z
  .object({
    currentPassword: currentPasswordSchema,
    displayName: optionalField(displayNameSchema),
    birthDate: optionalField(birthDateSchema),
  })
  .refine((value) => value.displayName !== undefined || value.birthDate !== undefined, {
    message: "Informe o nome ou a data de nascimento a corrigir.",
    path: ["displayName"],
  });
export type UpdateProfileRequest = z.infer<typeof updateProfileRequestSchema>;

export const changeEmailRequestSchema = z.object({
  newEmail: emailSchema,
  currentPassword: currentPasswordSchema,
});
export type ChangeEmailRequest = z.infer<typeof changeEmailRequestSchema>;

export const roleSchema = z.enum(["USER", "CREATOR", "ADMIN", "SUPER_ADMIN"]);
export type Role = z.infer<typeof roleSchema>;

/** Papéis da equipe administrativa (§4.4, ADR 0028). Só valem para ADMIN. */
export const adminRoleSchema = z.enum(["SUPPORT", "MODERATOR", "FINANCE"]);
export type AdminRole = z.infer<typeof adminRoleSchema>;

/**
 * Permissões do painel administrativo. Toda a administração consulta (`admin.read`); cada
 * papel acrescenta o que pode decidir. SUPER_ADMIN pode tudo, inclusive configurações e equipe.
 */
export const ADMIN_PERMISSIONS = [
  "admin.read",
  "creators.review",
  "moderation.act",
  "finance.act",
  "settings.manage",
  "staff.manage",
] as const;
export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<AdminRole, readonly AdminPermission[]> = {
  SUPPORT: ["admin.read"],
  MODERATOR: ["admin.read", "creators.review", "moderation.act"],
  FINANCE: ["admin.read", "finance.act"],
};

/** Permissões efetivas de uma conta. Fora da administração, nenhuma. */
export function adminPermissionsFor(
  role: Role,
  adminRoles: readonly AdminRole[],
): AdminPermission[] {
  if (role === "SUPER_ADMIN") return [...ADMIN_PERMISSIONS];
  if (role !== "ADMIN") return [];
  const granted = new Set<AdminPermission>(["admin.read"]);
  for (const adminRole of adminRoles) {
    for (const permission of ROLE_PERMISSIONS[adminRole]) granted.add(permission);
  }
  return ADMIN_PERMISSIONS.filter((permission) => granted.has(permission));
}

export const currentUserSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  role: roleSchema,
  twoFactorEnabled: z.boolean(),
  /** Conta administrativa sem verificação em duas etapas: deve configurá-la antes de usar o painel. */
  twoFactorSetupRequired: z.boolean(),
  /** Permissões administrativas efetivas (vazio fora da administração). */
  adminPermissions: z.array(z.enum(ADMIN_PERMISSIONS)),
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

// ---- Verificação em duas etapas (TOTP) ----

/** Código de 6 dígitos do aplicativo autenticador. */
export const totpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, AUTH_MESSAGES.twoFactorCodeFormat);

/** Código do aplicativo OU código de recuperação ("xxxxx-xxxxx"). */
export const secondFactorCodeSchema = z
  .string()
  .trim()
  .min(6, AUTH_MESSAGES.twoFactorCodeRequired)
  .max(20, AUTH_MESSAGES.twoFactorCodeRequired);

/** Resposta do login quando a conta tem verificação em duas etapas: falta o segundo passo. */
export const twoFactorChallengeResponseSchema = z.object({
  twoFactorRequired: z.literal(true),
  /** Opaco e de curta duração; enviar em POST /v1/auth/login/two-factor. */
  challengeToken: z.string(),
});
export const loginResponseSchema = z.union([
  sessionResponseSchema,
  twoFactorChallengeResponseSchema,
]);
export type LoginResponse = z.infer<typeof loginResponseSchema>;

export const twoFactorLoginRequestSchema = z.object({
  challengeToken: z.string().min(1).max(2000),
  code: secondFactorCodeSchema,
});

export const twoFactorSetupRequestSchema = z.object({ currentPassword: currentPasswordSchema });
export const twoFactorSetupResponseSchema = z.object({
  /** Para digitar no aplicativo quando não for possível ler o QR Code. */
  secret: z.string(),
  /** Conteúdo do QR Code. */
  otpauthUri: z.string(),
});

export const twoFactorConfirmRequestSchema = z.object({ code: totpCodeSchema });

/** Desativar ou gerar novos códigos: senha atual + código (aplicativo ou recuperação). */
export const twoFactorSensitiveRequestSchema = z.object({
  currentPassword: currentPasswordSchema,
  code: secondFactorCodeSchema,
});

export const recoveryCodesResponseSchema = z.object({
  /** Mostrados uma única vez. Cada um vale para um acesso. */
  recoveryCodes: z.array(z.string()),
});
