import { isIP } from "node:net";
import { z } from "zod";
import { parseKeyring } from "../shared/security/encryption.js";

/**
 * Variáveis de ambiente da API, validadas na inicialização (PRODUCT_SPEC §3.3).
 * A aplicação NÃO sobe com configuração inválida.
 */
const booleanFromString = z.enum(["true", "false"]).transform((value) => value === "true");

const corsOrigins = z
  .string()
  .min(1)
  .transform((value) =>
    value
      .split(",")
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
  )
  .pipe(z.array(z.url({ protocol: /^https?$/ })).min(1));

/**
 * Proxies confiáveis: "false" ou lista de IPs/CIDRs (ex.: "127.0.0.1,::1,10.0.0.0/8").
 * "true" e contagem de saltos são recusados: com eles, qualquer cliente forjaria o próprio IP
 * no X-Forwarded-For e escaparia do rate limit e do bloqueio (alerta da doc do Fastify).
 */
function isAddressOrCidr(value: string): boolean {
  const [address = "", prefix, ...rest] = value.split("/");
  const family = isIP(address);
  if (family === 0 || rest.length > 0) return false;
  if (prefix === undefined) return true;
  if (!/^\d{1,3}$/.test(prefix)) return false;
  return Number(prefix) <= (family === 4 ? 32 : 128);
}

const trustProxy = z
  .string()
  .trim()
  .transform((value, ctx) => {
    if (value === "false" || value === "") return false as const;
    const entries = value
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
    const invalid = entries.filter((entry) => !isAddressOrCidr(entry));
    if (entries.length === 0 || invalid.length > 0) {
      ctx.addIssue({
        code: "custom",
        message:
          'use "false" ou uma lista de IPs/CIDRs separados por vírgula (ex.: "127.0.0.1,::1"); "true" não é aceito.',
      });
      return z.NEVER;
    }
    return entries;
  });

const envSchema = z
  .object({
    APP_ENV: z.enum(["local", "test", "staging", "production"]),
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PAYMENTS_MODE: z.enum(["sandbox", "live"]).default("sandbox"),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    API_HOST: z.string().min(1).default("127.0.0.1"),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    /** Lista separada por vírgula das origens do frontend autorizadas (CORS). */
    CORS_ORIGINS: corsOrigins,
    /** Endereços dos proxies confiáveis (o site Next.js). Afeta o IP do rate limit e dos bloqueios. */
    TRUST_PROXY: trustProxy.default(false),
    /** Limite global de requisições por IP por minuto. Endpoints sensíveis terão limites próprios. */
    RATE_LIMIT_GLOBAL_PER_MINUTE: z.coerce.number().int().min(1).default(300),
    /** Limite por usuário logado por minuto, somado ao limite por IP (§13). */
    RATE_LIMIT_USER_PER_MINUTE: z.coerce.number().int().min(1).default(240),
    /** Cadastros por IP por hora (§6.2). Só os testes E2E sobem este valor. */
    RATE_LIMIT_REGISTER_PER_HOUR: z.coerce.number().int().min(1).max(1000).default(10),
    /** Tentativas de login por IP por minuto. Só os testes E2E sobem este valor. */
    RATE_LIMIT_LOGIN_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(20),

    /** Chaves AES-256 em base64: "1:<chave>,2:<chave>". Gere com `pnpm setup:env`. */
    DATA_ENCRYPTION_KEYS: z.string().min(1),
    DATA_ENCRYPTION_ACTIVE_KEY_VERSION: z.coerce.number().int().min(1),

    /** Endereço público do frontend (links nos e-mails). */
    APP_WEB_URL: z.url({ protocol: /^https?$/ }),
    /** Segredo do token CSRF (mín. 32 caracteres). Gere com `pnpm setup:env`. */
    CSRF_SECRET: z.string().min(32),
    /**
     * Segredo compartilhado com o site (ADR 0036, mín. 32 caracteres). Vazio = desligado (rede
     * interna, só o site alcança a API). Use quando a API tiver endereço público.
     */
    SITE_API_SECRET: z
      .string()
      .trim()
      .transform((value) => value || undefined)
      .pipe(z.string().min(32).optional())
      .optional(),
    /** Cookie de sessão só por HTTPS. Obrigatório fora do ambiente local/test. */
    COOKIE_SECURE: booleanFromString.default(true),
    SESSION_ABSOLUTE_TTL_HOURS: z.coerce.number().int().min(1).max(8760).default(720),
    SESSION_IDLE_TTL_HOURS: z.coerce.number().int().min(1).max(8760).default(168),
    SESSION_ROTATION_HOURS: z.coerce.number().int().min(1).max(720).default(24),
    EMAIL_VERIFICATION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(48),
    /** Validade curta do link de redefinição de senha (§6.2). */
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(180).default(60),
    EMAIL_CHANGE_TTL_HOURS: z.coerce.number().int().min(1).max(72).default(24),

    EMAIL_PROVIDER: z.enum(["smtp", "sandbox"]).default("smtp"),
    EMAIL_FROM: z.string().min(3),
    /** Quem recebe os alertas operacionais (§18), separados por vírgula. Vazio: só ficam no log. */
    ALERT_EMAILS: z
      .string()
      .default("")
      .transform((value) =>
        value
          .split(",")
          .map((email) => email.trim())
          .filter((email) => email.length > 0),
      )
      .pipe(z.array(z.email())),
    SMTP_HOST: z.string().min(1).default("localhost"),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
    SMTP_SECURE: booleanFromString.default(false),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),

    /**
     * Armazenamento de arquivos (D63). "local" (pasta no disco) só em local/test; o adaptador
     * do Cloudflare R2 entra quando o fundador criar a conta.
     */
    STORAGE_DRIVER: z.enum(["local"]).default("local"),
    /** Pasta do armazenamento local. Caminho relativo parte da raiz do monorepo. */
    STORAGE_LOCAL_DIR: z.string().min(1).default(".storage"),
    /**
     * Provedor de verificação de identidade (D66). Só "sandbox" por enquanto: simula o
     * resultado e nunca vale como verificação real. O provedor real entra na Fase 6.
     */
    KYC_PROVIDER: z.enum(["sandbox"]).default("sandbox"),
    /**
     * Segredo com que o simulador de pagamentos assina os avisos (webhooks) que envia
     * (§10.8). Gere com `pnpm setup:env`. O provedor real terá o próprio segredo (D39).
     */
    PAYMENTS_SANDBOX_WEBHOOK_SECRET: z
      .string({ error: "obrigatório: rode `pnpm setup:env` para gerar um valor local." })
      .min(32, "mínimo de 32 caracteres: rode `pnpm setup:env` para gerar um valor local."),
  })
  .superRefine((env, ctx) => {
    // Regra inegociável 6 (PROMPT.md) e PRODUCT_SPEC §10.3: "live" exige credenciais de produção
    // completas e aprovação explícita do fundador. Nesta fase não existe provedor configurado,
    // portanto "live" é sempre recusado.
    if (env.PAYMENTS_MODE === "live") {
      ctx.addIssue({
        code: "custom",
        path: ["PAYMENTS_MODE"],
        message:
          "PAYMENTS_MODE=live não é permitido: nenhum provedor de pagamento real está configurado e não há aprovação do fundador.",
      });
    }
    try {
      parseKeyring(env.DATA_ENCRYPTION_KEYS, env.DATA_ENCRYPTION_ACTIVE_KEY_VERSION);
    } catch (error) {
      // A mensagem de parseKeyring nunca contém o valor das chaves.
      ctx.addIssue({
        code: "custom",
        path: ["DATA_ENCRYPTION_KEYS"],
        message: error instanceof Error ? error.message : "chaves inválidas.",
      });
    }
    if (
      env.EMAIL_PROVIDER === "sandbox" &&
      (env.APP_ENV === "production" || env.APP_ENV === "staging")
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["EMAIL_PROVIDER"],
        message: "EMAIL_PROVIDER=sandbox só é permitido nos ambientes local e test.",
      });
    }
    if (
      env.STORAGE_DRIVER === "local" &&
      (env.APP_ENV === "production" || env.APP_ENV === "staging")
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["STORAGE_DRIVER"],
        message:
          "STORAGE_DRIVER=local só é permitido nos ambientes local e test. O Cloudflare R2 (D63) precisa ser configurado antes.",
      });
    }
    if (env.KYC_PROVIDER === "sandbox" && env.APP_ENV === "production") {
      ctx.addIssue({
        code: "custom",
        path: ["KYC_PROVIDER"],
        message:
          "KYC_PROVIDER=sandbox não é permitido em produção: a verificação seria simulada. Configure o provedor real (D66).",
      });
    }
    if (!env.COOKIE_SECURE && (env.APP_ENV === "production" || env.APP_ENV === "staging")) {
      ctx.addIssue({
        code: "custom",
        path: ["COOKIE_SECURE"],
        message: "COOKIE_SECURE=false só é permitido nos ambientes local e test.",
      });
    }
    if (env.SESSION_IDLE_TTL_HOURS > env.SESSION_ABSOLUTE_TTL_HOURS) {
      ctx.addIssue({
        code: "custom",
        path: ["SESSION_IDLE_TTL_HOURS"],
        message: "SESSION_IDLE_TTL_HOURS não pode ser maior que SESSION_ABSOLUTE_TTL_HOURS.",
      });
    }
    if (env.APP_ENV === "production" && env.NODE_ENV !== "production") {
      ctx.addIssue({
        code: "custom",
        path: ["NODE_ENV"],
        message: "APP_ENV=production exige NODE_ENV=production.",
      });
    }
  });

export type Config = z.output<typeof envSchema>;

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Configuração inválida:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`);
    this.name = "ConfigError";
  }
}

/**
 * Lê e valida a configuração. As mensagens de erro citam apenas o NOME da variável,
 * nunca o valor (que pode ser um segredo).
 */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const name = issue.path.join(".") || "(raiz)";
      return `${name}: ${issue.message}`;
    });
    throw new ConfigError(issues);
  }
  return result.data;
}
