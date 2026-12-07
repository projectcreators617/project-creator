import {
  activeSessionsResponseSchema,
  changeEmailRequestSchema,
  changePasswordRequestSchema,
  updateProfileRequestSchema,
  resetPasswordRequestSchema,
  emailOnlyRequestSchema,
  loginRequestSchema,
  loginResponseSchema,
  recoveryCodesResponseSchema,
  twoFactorConfirmRequestSchema,
  twoFactorLoginRequestSchema,
  twoFactorSensitiveRequestSchema,
  twoFactorSetupRequestSchema,
  twoFactorSetupResponseSchema,
  messageResponseSchema,
  registerRequestSchema,
  sessionResponseSchema,
  tokenRequestSchema,
  type SessionResponse,
  adminPermissionsFor,
} from "@pc/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { NotFoundError, UnauthorizedError } from "../../shared/errors.js";
import { recordAudit } from "../audit/audit.service.js";
import {
  clearSessionCookie,
  requestMeta,
  requireAuth,
  setSessionCookie,
  type AuthContext,
} from "./auth.plugin.js";
import {
  login,
  logout,
  register,
  resendVerification,
  verifyEmail,
  type AuthDeps,
} from "./auth.service.js";
import {
  changePassword,
  updateProfile,
  confirmEmailChange,
  requestEmailChange,
  requestPasswordReset,
  resetPassword,
} from "./account.service.js";
import { csrfTokenFor } from "./csrf.js";
import { listActiveSessions, revokeOtherSessions, revokeOwnSession } from "./session.service.js";
import {
  confirmTwoFactorSetup,
  disableTwoFactor,
  loginWithSecondFactor,
  regenerateRecoveryCodes,
  startTwoFactorSetup,
  twoFactorSetupRequired,
} from "./two-factor/two-factor.service.js";
import { withTokenThrottle } from "./throttle/throttle.service.js";
import { describeUserAgent } from "./user-agent.js";

/** Mensagens genéricas: não revelam se o e-mail tem conta (§6.2). */
export const AUTH_RESPONSE_MESSAGES = {
  registered:
    "Se os dados estiverem corretos, enviamos um e-mail para confirmar o cadastro. Confira sua caixa de entrada.",
  verificationResent:
    "Se houver uma conta pendente de confirmação com este e-mail, enviamos um novo link.",
  emailVerified: "E-mail confirmado.",
  otherSessionsRevoked: "As outras sessões foram encerradas.",
  passwordResetRequested:
    "Se houver uma conta com este e-mail, enviamos um link para criar uma nova senha.",
  passwordReset: "Senha alterada. Entre novamente com a nova senha.",
  passwordChanged: "Senha alterada. As outras sessões foram encerradas.",
  emailChangeRequested:
    "Enviamos um link de confirmação para o novo e-mail. A troca só vale depois da confirmação.",
  emailChanged: "E-mail alterado.",
  profileUpdated: "Dados atualizados.",
  twoFactorDisabled: "Verificação em duas etapas desativada.",
} as const;

/** Rotas logadas contam por conta: várias pessoas atrás do mesmo IP não dividem a cota. */
const byUser = (request: FastifyRequest) => request.auth?.userId ?? request.ip;

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

function sessionResponse(
  sessionId: string,
  user: Pick<
    AuthContext["user"],
    "id" | "email" | "displayName" | "role" | "adminRoles" | "emailVerifiedAt" | "twoFactorEnabled"
  >,
  csrfSecret: string,
): SessionResponse {
  return {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      emailVerified: user.emailVerifiedAt !== null,
      twoFactorEnabled: user.twoFactorEnabled,
      twoFactorSetupRequired: twoFactorSetupRequired(user, user.twoFactorEnabled),
      adminPermissions: adminPermissionsFor(user.role, user.adminRoles),
    },
    csrfToken: csrfTokenFor(sessionId, csrfSecret),
  };
}

export const authRoutes: FastifyPluginAsyncZod<{ deps: AuthDeps }> = async (app, { deps }) => {
  const { config } = deps;

  app.post(
    "/auth/register",
    {
      config: {
        csrf: false,
        rateLimit: { max: config.RATE_LIMIT_REGISTER_PER_HOUR, timeWindow: "1 hour" },
      },
      schema: { body: registerRequestSchema, response: { 202: messageResponseSchema } },
    },
    async (request, reply) => {
      await register(deps, request.body, requestMeta(request));
      return reply.code(202).send({ message: AUTH_RESPONSE_MESSAGES.registered });
    },
  );

  app.post(
    "/auth/verify-email",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: { body: tokenRequestSchema, response: { 200: messageResponseSchema } },
    },
    async (request) => {
      const meta = requestMeta(request);
      await withTokenThrottle(deps, meta, () => verifyEmail(deps, request.body.token, meta));
      return { message: AUTH_RESPONSE_MESSAGES.emailVerified };
    },
  );

  app.post(
    "/auth/resend-verification",
    {
      config: { rateLimit: { max: 5, timeWindow: "1 hour" } },
      schema: { body: emailOnlyRequestSchema, response: { 202: messageResponseSchema } },
    },
    async (request, reply) => {
      await resendVerification(deps, request.body.email, requestMeta(request));
      return reply.code(202).send({ message: AUTH_RESPONSE_MESSAGES.verificationResent });
    },
  );

  app.post(
    "/auth/login",
    {
      config: {
        csrf: false,
        rateLimit: { max: config.RATE_LIMIT_LOGIN_PER_MINUTE, timeWindow: "1 minute" },
      },
      schema: { body: loginRequestSchema, response: { 200: loginResponseSchema } },
    },
    async (request, reply) => {
      const result = await login(
        deps,
        request.body,
        requestMeta(request),
        request.auth?.sessionId ?? null,
      );
      if (result.kind === "two_factor") {
        return { twoFactorRequired: true as const, challengeToken: result.challengeToken };
      }
      setSessionCookie(reply, config, result.token, result.expiresAt);
      return sessionResponse(result.sessionId, result.user, config.CSRF_SECRET);
    },
  );

  app.post(
    "/auth/login/two-factor",
    {
      config: { csrf: false, rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: { body: twoFactorLoginRequestSchema, response: { 200: sessionResponseSchema } },
    },
    async (request, reply) => {
      const result = await loginWithSecondFactor(
        deps,
        request.body,
        requestMeta(request),
        request.auth?.sessionId ?? null,
      );
      setSessionCookie(reply, config, result.token, result.expiresAt);
      return sessionResponse(result.sessionId, result.user, config.CSRF_SECRET);
    },
  );

  app.get(
    "/auth/session",
    { preHandler: requireAuth, schema: { response: { 200: sessionResponseSchema } } },
    async (request) => {
      const auth = authOf(request);
      return sessionResponse(auth.sessionId, auth.user, config.CSRF_SECRET);
    },
  );

  app.post("/auth/logout", { schema: { response: { 204: z.null() } } }, async (request, reply) => {
    if (request.auth) await logout(deps, request.auth, requestMeta(request));
    clearSessionCookie(reply, config);
    return reply.code(204).send(null);
  });

  app.get(
    "/auth/sessions",
    { preHandler: requireAuth, schema: { response: { 200: activeSessionsResponseSchema } } },
    async (request) => {
      const auth = authOf(request);
      const sessions = await listActiveSessions(deps.prisma, auth.userId, config);
      return {
        sessions: sessions.map((session) => ({
          id: session.id,
          createdAt: session.createdAt.toISOString(),
          lastSeenAt: session.lastSeenAt.toISOString(),
          device: describeUserAgent(session.userAgent),
          current: session.id === auth.sessionId,
        })),
      };
    },
  );

  app.delete(
    "/auth/sessions/:id",
    {
      preHandler: requireAuth,
      schema: { params: z.object({ id: z.uuid() }), response: { 204: z.null() } },
    },
    async (request, reply) => {
      const auth = authOf(request);
      // Só revoga sessão do PRÓPRIO usuário; id de outra pessoa = 404 (não revela que existe).
      const revoked = await revokeOwnSession(
        deps.prisma,
        auth.userId,
        request.params.id,
        "revoked_by_user",
      );
      if (!revoked) throw new NotFoundError();
      await recordAudit(
        deps.prisma,
        {
          action: "auth.session.revoked",
          actorType: "USER",
          actorUserId: auth.userId,
          resourceType: "Session",
          resourceId: request.params.id,
        },
        requestMeta(request),
      );
      if (request.params.id === auth.sessionId) clearSessionCookie(reply, config);
      return reply.code(204).send(null);
    },
  );

  app.post(
    "/auth/sessions/revoke-others",
    { preHandler: requireAuth, schema: { response: { 200: messageResponseSchema } } },
    async (request) => {
      const auth = authOf(request);
      const count = await revokeOtherSessions(
        deps.prisma,
        auth.userId,
        auth.sessionId,
        "revoked_by_user",
      );
      await recordAudit(
        deps.prisma,
        {
          action: "auth.session.revoked_others",
          actorType: "USER",
          actorUserId: auth.userId,
          after: { count },
        },
        requestMeta(request),
      );
      return { message: AUTH_RESPONSE_MESSAGES.otherSessionsRevoked };
    },
  );

  app.post(
    "/auth/password/forgot",
    {
      config: { rateLimit: { max: 5, timeWindow: "1 hour" } },
      schema: { body: emailOnlyRequestSchema, response: { 202: messageResponseSchema } },
    },
    async (request, reply) => {
      await requestPasswordReset(deps, request.body.email, requestMeta(request));
      return reply.code(202).send({ message: AUTH_RESPONSE_MESSAGES.passwordResetRequested });
    },
  );

  app.post(
    "/auth/password/reset",
    {
      config: { rateLimit: { max: 10, timeWindow: "15 minutes" } },
      schema: { body: resetPasswordRequestSchema, response: { 200: messageResponseSchema } },
    },
    async (request, reply) => {
      const meta = requestMeta(request);
      await withTokenThrottle(deps, meta, () => resetPassword(deps, request.body, meta));
      // Todas as sessões foram encerradas, inclusive a deste navegador, se houver.
      clearSessionCookie(reply, config);
      return { message: AUTH_RESPONSE_MESSAGES.passwordReset };
    },
  );

  app.post(
    "/auth/password/change",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 10, timeWindow: "15 minutes", keyGenerator: byUser } },
      schema: { body: changePasswordRequestSchema, response: { 200: messageResponseSchema } },
    },
    async (request) => {
      await changePassword(deps, authOf(request), request.body, requestMeta(request));
      return { message: AUTH_RESPONSE_MESSAGES.passwordChanged };
    },
  );

  app.post(
    "/auth/profile",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 10, timeWindow: "15 minutes", keyGenerator: byUser } },
      schema: { body: updateProfileRequestSchema, response: { 200: messageResponseSchema } },
    },
    async (request) => {
      await updateProfile(deps, authOf(request), request.body, requestMeta(request));
      return { message: AUTH_RESPONSE_MESSAGES.profileUpdated };
    },
  );

  app.post(
    "/auth/email/change",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 5, timeWindow: "1 hour", keyGenerator: byUser } },
      schema: { body: changeEmailRequestSchema, response: { 202: messageResponseSchema } },
    },
    async (request, reply) => {
      await requestEmailChange(deps, authOf(request), request.body, requestMeta(request));
      return reply.code(202).send({ message: AUTH_RESPONSE_MESSAGES.emailChangeRequested });
    },
  );

  app.post(
    "/auth/email/confirm",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: { body: tokenRequestSchema, response: { 200: messageResponseSchema } },
    },
    async (request) => {
      const meta = requestMeta(request);
      await withTokenThrottle(deps, meta, () => confirmEmailChange(deps, request.body.token, meta));
      return { message: AUTH_RESPONSE_MESSAGES.emailChanged };
    },
  );

  app.post(
    "/auth/two-factor/setup",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 10, timeWindow: "15 minutes", keyGenerator: byUser } },
      schema: {
        body: twoFactorSetupRequestSchema,
        response: { 200: twoFactorSetupResponseSchema },
      },
    },
    async (request) =>
      startTwoFactorSetup(
        deps,
        authOf(request),
        request.body.currentPassword,
        requestMeta(request),
      ),
  );

  app.post(
    "/auth/two-factor/confirm",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 10, timeWindow: "1 minute", keyGenerator: byUser } },
      schema: {
        body: twoFactorConfirmRequestSchema,
        response: { 200: recoveryCodesResponseSchema },
      },
    },
    async (request) => ({
      recoveryCodes: await confirmTwoFactorSetup(
        deps,
        authOf(request),
        request.body.code,
        requestMeta(request),
      ),
    }),
  );

  app.post(
    "/auth/two-factor/disable",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 10, timeWindow: "15 minutes", keyGenerator: byUser } },
      schema: { body: twoFactorSensitiveRequestSchema, response: { 200: messageResponseSchema } },
    },
    async (request) => {
      await disableTwoFactor(deps, authOf(request), request.body, requestMeta(request));
      return { message: AUTH_RESPONSE_MESSAGES.twoFactorDisabled };
    },
  );

  app.post(
    "/auth/two-factor/recovery-codes",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 10, timeWindow: "15 minutes", keyGenerator: byUser } },
      schema: {
        body: twoFactorSensitiveRequestSchema,
        response: { 200: recoveryCodesResponseSchema },
      },
    },
    async (request) => ({
      recoveryCodes: await regenerateRecoveryCodes(
        deps,
        authOf(request),
        request.body,
        requestMeta(request),
      ),
    }),
  );
};
