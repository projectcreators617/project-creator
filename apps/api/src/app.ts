import Fastify, { LogController, type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import swagger from "@fastify/swagger";
import rateLimit from "@fastify/rate-limit";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { BRAND } from "@pc/contracts";
import type { Config } from "./config/env.js";
import { RateLimitedError } from "./shared/errors.js";
import { registerErrorHandling } from "./shared/error-handler.js";
import { generateRequestId, loggerOptions, REQUEST_ID_HEADER } from "./shared/logger.js";
import { registerSiteAuth } from "./shared/security/site-auth.js";
import { healthRoutes, type ReadinessCheck } from "./modules/health/health.routes.js";
import { registerAuth } from "./modules/auth/auth.plugin.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import { creatorsRoutes } from "./modules/creators/creators.routes.js";
import { localStorageRoutes } from "./modules/media/local-storage.routes.js";
import { mediaRoutes } from "./modules/media/media.routes.js";
import { postsRoutes } from "./modules/posts/posts.routes.js";
import { kycRoutes } from "./modules/kyc/kyc.routes.js";
import { discoveryRoutes } from "./modules/discovery/discovery.routes.js";
import { favoritesRoutes } from "./modules/favorites/favorites.routes.js";
import { notificationsRoutes } from "./modules/notifications/notifications.routes.js";
import { reportsRoutes } from "./modules/reports/reports.routes.js";
import { plansRoutes } from "./modules/plans/plans.routes.js";
import { commissionRoutes } from "./modules/commission/commission.routes.js";
import { staffRoutes } from "./modules/staff/staff.routes.js";
import { accessRoutes } from "./modules/access/access.routes.js";
import { adminUsersRoutes } from "./modules/admin-users/admin-users.routes.js";
import { adminOpsRoutes } from "./modules/admin-ops/admin-ops.routes.js";
import { accountDeletionRoutes, privacyRoutes } from "./modules/privacy/privacy.routes.js";
import { createKycProvider } from "./providers/kyc/kyc-provider.js";
import { createPaymentProvider, type PaymentProvider } from "./providers/payments/index.js";
import { ingestWebhook } from "./modules/payments/webhooks.service.js";
import { paymentWebhookRoutes } from "./modules/payments/webhooks.routes.js";
import { subscriptionsRoutes } from "./modules/subscriptions/subscriptions.routes.js";
import { payoutsRoutes } from "./modules/payouts/payouts.routes.js";
import { adminFinanceRoutes } from "./modules/refunds/admin-finance.routes.js";
import {
  LocalStorageProvider,
  storageSigningKey,
  type StorageProvider,
} from "./providers/storage/index.js";
import type { AuthDeps } from "./modules/auth/auth.service.js";

export const API_PREFIX = "/v1";

export interface BuildAppOptions {
  /** Checagens do /ready (banco, fila...). Obrigatório: sem elas o /ready não teria significado. */
  readinessChecks: Record<string, ReadinessCheck>;
  /**
   * Dependências de banco/fila/cifra. Ausentes só em testes do núcleo HTTP;
   * sem elas, autenticação e rotas de negócio não são registradas.
   */
  deps?: Omit<AuthDeps, "config"> & { storage: StorageProvider };
  /** Permite desligar o logger nos testes. */
  logger?: boolean;
  /** Rotas extras registradas sob /v1 (usado por testes de integração do app). */
  registerV1?: (app: FastifyInstance) => Promise<void> | void;
  /** Registra o gerador de OpenAPI (só no script `pnpm --filter @pc/api openapi`). */
  openapi?: boolean;
}

/**
 * Monta a aplicação sem abrir porta (testável via `app.inject`).
 */
export async function buildApp(config: Config, options: BuildAppOptions) {
  const base = Fastify({
    logger: options.logger === false ? false : loggerOptions(config),
    logController: new LogController({
      requestIdLogLabel: "requestId",
      // /health é chamado o tempo todo por monitores; não poluir os logs.
      disableRequestLogging: (request) => request.url === "/health",
    }),
    genReqId: generateRequestId,
    requestIdHeader: false,
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 1_048_576, // 1 MB para JSON; uploads de mídia vão direto ao storage (§7.2).
    // Tokens das URLs assinadas do armazenamento local passam de 100 caracteres (padrão).
    routerOptions: { maxParamLength: 1000 },
  });
  registerErrorHandling(base);

  const app = base.withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  if (options.openapi) {
    // Documento gerado dos próprios schemas Zod das rotas (PRODUCT_SPEC §2.1). Não é servido
    // pela API: o script grava docs/api/openapi.json. Precisa vir antes das rotas.
    await app.register(swagger, {
      openapi: {
        info: {
          title: `${BRAND.name} — API`,
          description: "API da plataforma: autenticação, conta e criadores.",
          version: "1.0.0",
        },
      },
      transform: jsonSchemaTransform,
    });
  }

  app.addHook("onRequest", async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });

  // Antes do limite por IP: corrige o IP do visitante e recusa quem não é o site (ADR 0036).
  if (config.SITE_API_SECRET) registerSiteAuth(app, config.SITE_API_SECRET);

  // Cabeçalhos de segurança (§13). A API só serve JSON: CSP fechada.
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
    },
    hsts: { maxAge: 31_536_000, includeSubDomains: true },
    referrerPolicy: { policy: "no-referrer" },
    crossOriginResourcePolicy: { policy: "same-site" },
  });
  app.addHook("onSend", async (_request, reply) => {
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  });

  // CORS restrito às origens da aplicação (§13).
  await app.register(cors, {
    origin: config.CORS_ORIGINS,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "X-CSRF-Token", REQUEST_ID_HEADER],
    exposedHeaders: [REQUEST_ID_HEADER],
    maxAge: 600,
  });

  // Rate limit global por IP. Limites mais rígidos por rota (auth, upload, checkout) vêm depois.
  // Armazenamento em memória: suficiente para 1 instância; ver docs/adr/0005.
  await app.register(rateLimit, {
    global: true,
    max: config.RATE_LIMIT_GLOBAL_PER_MINUTE,
    timeWindow: "1 minute",
    errorResponseBuilder: (_request, context) =>
      new RateLimitedError(Math.max(1, Math.ceil(context.ttl / 1000))),
  });

  await app.register(healthRoutes, { readinessChecks: options.readinessChecks });

  const deps = options.deps ? { ...options.deps, config } : undefined;
  if (deps) {
    await registerAuth(app, deps);
    // Limite por usuário logado em todas as rotas (§13), além do limite por IP acima. A sessão
    // já foi lida no onRequest. Arquivos do armazenamento local ficam de fora: uma página com
    // muitas imagens não deve esgotar o limite (em produção eles vêm direto do R2).
    // createRateLimit, e não rateLimit(): este marca a requisição como já limitada e seria
    // ignorado depois do limite global.
    const perUser = app.createRateLimit({
      max: config.RATE_LIMIT_USER_PER_MINUTE,
      timeWindow: "1 minute",
      keyGenerator: (request) => `user:${request.auth?.userId ?? ""}`,
    });
    app.addHook("preHandler", async (request) => {
      if (!request.auth || request.url.startsWith(`${API_PREFIX}/storage/`)) return;
      const result = await perUser(request);
      if (!result.isAllowed && result.isExceeded) {
        throw new RateLimitedError(Math.max(1, result.ttlInSeconds));
      }
    });
  }

  await app.register(
    async (v1) => {
      if (deps) {
        await v1.register(authRoutes, { deps });
        await v1.register(creatorsRoutes, { deps });
        await v1.register(mediaRoutes, { deps });
        await v1.register(postsRoutes, { deps });
        await v1.register(discoveryRoutes, { deps });
        await v1.register(favoritesRoutes, { deps });
        await v1.register(notificationsRoutes, { deps });
        await v1.register(reportsRoutes, { deps });
        await v1.register(plansRoutes, { deps });
        await v1.register(commissionRoutes, { deps });
        await v1.register(staffRoutes, { deps });
        await v1.register(accessRoutes, { deps });
        await v1.register(adminOpsRoutes, { deps });
        await v1.register(privacyRoutes, { deps });
        await v1.register(kycRoutes, { deps: { ...deps, kyc: createKycProvider(config) } });
        // O simulador entrega os avisos que gera pelo mesmo caminho do endpoint de webhook.
        const payments: PaymentProvider = createPaymentProvider(
          config,
          deps.prisma,
          (raw, headers) =>
            ingestWebhook(
              { prisma: deps.prisma, boss: deps.boss, provider: payments },
              raw,
              headers,
            ),
        );
        await v1.register(paymentWebhookRoutes, {
          deps: { prisma: deps.prisma, boss: deps.boss, provider: payments },
        });
        await v1.register(subscriptionsRoutes, {
          deps: { prisma: deps.prisma, provider: payments },
        });
        await v1.register(adminFinanceRoutes, {
          deps: { prisma: deps.prisma, provider: payments },
        });
        await v1.register(payoutsRoutes, { deps: { ...deps, provider: payments } });
        await v1.register(adminUsersRoutes, {
          deps: { prisma: deps.prisma, provider: payments },
        });
        await v1.register(accountDeletionRoutes, { deps: { ...deps, provider: payments } });
        if (deps.storage instanceof LocalStorageProvider) {
          await v1.register(localStorageRoutes, {
            storage: deps.storage,
            signingKey: storageSigningKey(config.CSRF_SECRET),
          });
        }
      }
      if (options.registerV1) await options.registerV1(v1);
    },
    { prefix: API_PREFIX },
  );

  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;
