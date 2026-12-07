import {
  addSignupInvitesRequestSchema,
  addSignupInvitesResponseSchema,
  adminAccessResponseSchema,
  messageResponseSchema,
  setInviteOnlyRequestSchema,
} from "@pc/contracts";
import type { PrismaClient } from "@pc/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { UnauthorizedError } from "../../shared/errors.js";
import { requestMeta, requirePermission, type AuthContext } from "../auth/auth.plugin.js";
import {
  addSignupInvites,
  getAdminAccess,
  revokeSignupInvite,
  setInviteOnly,
} from "./access.service.js";

const PRIVATE = "private, no-store";
const idParams = z.object({ id: z.uuid() });

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

/** Lançamento controlado (Fase 6): só SUPER_ADMIN (`settings.manage`), com 2FA. */
export const accessRoutes: FastifyPluginAsyncZod<{ deps: { prisma: PrismaClient } }> = async (
  app,
  { deps },
) => {
  const guard = requirePermission("settings.manage");

  app.get(
    "/admin/access",
    { preHandler: guard, schema: { response: { 200: adminAccessResponseSchema } } },
    async (_request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return getAdminAccess(deps.prisma);
    },
  );

  app.put(
    "/admin/access/invite-only",
    {
      preHandler: guard,
      config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
      schema: { body: setInviteOnlyRequestSchema, response: { 200: adminAccessResponseSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return setInviteOnly(deps.prisma, authOf(request), request.body, requestMeta(request));
    },
  );

  app.post(
    "/admin/access/invites",
    {
      preHandler: guard,
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        body: addSignupInvitesRequestSchema,
        response: { 200: addSignupInvitesResponseSchema },
      },
    },
    async (request) =>
      addSignupInvites(deps.prisma, authOf(request), request.body, requestMeta(request)),
  );

  app.post(
    "/admin/access/invites/:id/revoke",
    {
      preHandler: guard,
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: { params: idParams, response: { 200: messageResponseSchema } },
    },
    async (request) => {
      await revokeSignupInvite(
        deps.prisma,
        authOf(request),
        request.params.id,
        requestMeta(request),
      );
      return { message: "Convite retirado." };
    },
  );
};
