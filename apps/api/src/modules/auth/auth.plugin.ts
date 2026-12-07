import cookie from "@fastify/cookie";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@pc/db";
import { adminPermissionsFor, type AdminPermission } from "@pc/contracts";
import type { Config } from "../../config/env.js";
import type { RequestMeta } from "../../shared/db.js";
import { ForbiddenError, UnauthorizedError } from "../../shared/errors.js";
import { isValidCsrfToken } from "./csrf.js";
import { resolveSession, type ResolvedSession } from "./session.service.js";

export type AuthContext = Omit<ResolvedSession, "rotatedToken">;

declare module "fastify" {
  interface FastifyRequest {
    /** Sessão autenticada desta requisição, ou null. Definida apenas pelo servidor. */
    auth: AuthContext | null;
  }
  interface FastifyContextConfig {
    /** false só em rotas públicas que criam sessão (login/cadastro). Padrão: exige CSRF. */
    csrf?: boolean;
  }
}

export const CSRF_HEADER = "x-csrf-token";
const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** `__Host-` exige Secure, Path=/ e nenhum Domain: o cookie fica preso a este host. */
export function sessionCookieName(config: Pick<Config, "COOKIE_SECURE">): string {
  return config.COOKIE_SECURE ? "__Host-pc_session" : "pc_session";
}

export function setSessionCookie(
  reply: FastifyReply,
  config: Pick<Config, "COOKIE_SECURE">,
  token: string,
  expiresAt: Date,
): void {
  reply.setCookie(sessionCookieName(config), token, {
    httpOnly: true,
    secure: config.COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply, config: Pick<Config, "COOKIE_SECURE">) {
  reply.clearCookie(sessionCookieName(config), {
    httpOnly: true,
    secure: config.COOKIE_SECURE,
    sameSite: "lax",
    path: "/",
  });
}

export function requestMeta(request: FastifyRequest): RequestMeta {
  const userAgent = request.headers["user-agent"];
  return {
    ipAddress: request.ip ?? null,
    userAgent: typeof userAgent === "string" ? userAgent.slice(0, 300) : null,
    requestId: request.id ?? null,
  };
}

/**
 * preHandler do painel administrativo (§4.4): papel ADMIN/SUPER_ADMIN E verificação em duas
 * etapas ativa. Sem 2FA, o admin só consegue configurá-la.
 */
export async function requireAdmin(request: FastifyRequest): Promise<void> {
  const auth = request.auth;
  if (!auth) throw new UnauthorizedError();
  if (auth.user.role !== "ADMIN" && auth.user.role !== "SUPER_ADMIN") throw new ForbiddenError();
  if (!auth.user.twoFactorEnabled) throw new ForbiddenError("two_factor_required");
}

/**
 * Decisões do painel por permissão (§4.4, ADR 0028): consultar é de toda a administração;
 * decidir depende do papel (moderação, financeiro) e configurações e equipe só do SUPER_ADMIN.
 * Sempre com 2FA, como `requireAdmin`.
 */
export function requirePermission(permission: AdminPermission) {
  return async (request: FastifyRequest): Promise<void> => {
    await requireAdmin(request);
    const user = request.auth?.user;
    if (!user || !adminPermissionsFor(user.role, user.adminRoles).includes(permission)) {
      throw new ForbiddenError();
    }
  };
}

/** Use em preHandler das rotas que exigem login. */
export async function requireAuth(request: FastifyRequest): Promise<void> {
  if (!request.auth) throw new UnauthorizedError();
}

export function readSessionToken(
  request: FastifyRequest,
  config: Pick<Config, "COOKIE_SECURE">,
): string | null {
  const token = request.cookies[sessionCookieName(config)];
  return typeof token === "string" && token.length > 0 && token.length <= 200 ? token : null;
}

export async function registerAuth(
  app: FastifyInstance,
  deps: { config: Config; prisma: PrismaClient },
): Promise<void> {
  const { config, prisma } = deps;
  const allowedOrigins = new Set(config.CORS_ORIGINS.map((origin) => new URL(origin).origin));

  await app.register(cookie, { hook: "onRequest" });
  app.decorateRequest("auth", null);

  app.addHook("onRequest", async (request, reply) => {
    const unsafe = UNSAFE_METHODS.has(request.method);

    // 1) Origem: navegador de outro site não pode alterar estado (§13).
    if (unsafe) {
      const origin = request.headers.origin;
      if (typeof origin === "string" && !allowedOrigins.has(origin)) {
        throw new ForbiddenError("csrf_failed");
      }
      if (request.headers["sec-fetch-site"] === "cross-site") {
        throw new ForbiddenError("csrf_failed");
      }
    }

    // 2) Sessão pelo cookie.
    const token = readSessionToken(request, config);
    if (token) {
      const resolved = await resolveSession(prisma, token, config);
      if (!resolved) {
        clearSessionCookie(reply, config);
      } else {
        const { rotatedToken, ...auth } = resolved;
        request.auth = auth;
        if (rotatedToken) setSessionCookie(reply, config, rotatedToken, resolved.expiresAt);
        request.log = request.log.child({ userId: auth.userId });
      }
    }

    // 3) CSRF para requisições autenticadas que alteram estado.
    if (unsafe && request.auth && request.routeOptions.config?.csrf !== false) {
      if (
        !isValidCsrfToken(request.auth.sessionId, request.headers[CSRF_HEADER], config.CSRF_SECRET)
      ) {
        throw new ForbiddenError("csrf_failed");
      }
    }
  });
}
