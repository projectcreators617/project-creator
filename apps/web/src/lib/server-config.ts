import { SITE_AUTH_HEADER } from "@pc/contracts";
import { z } from "zod";

/**
 * Configuração do servidor do site, validada na primeira leitura (mesma regra da API:
 * nada de valor padrão perigoso fora do ambiente local).
 */
const schema = z
  .object({
    APP_ENV: z.enum(["local", "test", "staging", "production"]),
    PAYMENTS_MODE: z.enum(["sandbox", "live"]).default("sandbox"),
    /** Endereço interno da API (o navegador nunca fala com ela diretamente: usa /api/v1). */
    API_INTERNAL_URL: z.url({ protocol: /^https?$/ }).default("http://127.0.0.1:4000"),
    /**
     * Segredo compartilhado com a API (ADR 0036), enviado em toda chamada. Vazio = não envia
     * (API em rede interna). Precisa ser igual ao SITE_API_SECRET da API.
     */
    SITE_API_SECRET: z
      .string()
      .trim()
      .transform((value) => value || undefined)
      .pipe(z.string().min(32).optional())
      .optional(),
    /** Endereço público do site: links absolutos (Open Graph, endereço canônico). */
    APP_WEB_URL: z.url({ protocol: /^https?$/ }).default("http://localhost:3000"),
    /**
     * Cabeçalho com o IP real do visitante, definido pela borda de hospedagem (ex.: "x-real-ip").
     * Obrigatório em staging/produção. Sem ele (só local/test), o site não informa IP e a
     * API usa o endereço da conexão (a própria máquina).
     */
    CLIENT_IP_HEADER: z
      .string()
      .trim()
      .transform((value) => value || undefined)
      .pipe(
        z
          .string()
          .regex(/^[a-z0-9-]+$/i)
          .optional(),
      )
      .optional(),
  })
  .superRefine((env, ctx) => {
    const deployed = env.APP_ENV === "staging" || env.APP_ENV === "production";
    if (deployed && !env.APP_WEB_URL.startsWith("https://")) {
      ctx.addIssue({
        code: "custom",
        path: ["APP_WEB_URL"],
        message: "obrigatório em staging e produção, com https://.",
      });
    }
    if (deployed && !env.CLIENT_IP_HEADER) {
      ctx.addIssue({
        code: "custom",
        path: ["CLIENT_IP_HEADER"],
        message:
          "obrigatório em staging e produção: sem ele, o bloqueio por IP da API não funciona ou pode ser burlado.",
      });
    }
  });

export type WebServerConfig = z.infer<typeof schema>;

let cached: WebServerConfig | undefined;

export function parseServerConfig(env: Record<string, string | undefined>): WebServerConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Mensagens sem valores recebidos (podem conter segredos).
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Configuração inválida do site:\n${issues.join("\n")}`);
  }
  return parsed.data;
}

/** Acrescenta o segredo do site (ADR 0036) a uma chamada para a API, se configurado. */
export function addSiteAuth(headers: Headers): Headers {
  const { SITE_API_SECRET } = serverConfig();
  if (SITE_API_SECRET) headers.set(SITE_AUTH_HEADER, SITE_API_SECRET);
  return headers;
}

export function serverConfig(): WebServerConfig {
  cached ??= parseServerConfig(process.env);
  return cached;
}
