import { z } from "zod";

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
    /** Só "true" quando a API estiver atrás de um proxy confiável (afeta o IP usado no rate limit). */
    TRUST_PROXY: booleanFromString.default(false),
    /** Limite global de requisições por IP por minuto. Endpoints sensíveis terão limites próprios. */
    RATE_LIMIT_GLOBAL_PER_MINUTE: z.coerce.number().int().min(1).default(300),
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
