import { z } from "zod";
import {
  notificationsQuerySchema,
  notificationsResponseSchema,
  unreadCountResponseSchema,
} from "@pc/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Db } from "../../shared/db.js";
import { UnauthorizedError } from "../../shared/errors.js";
import { requireAuth, type AuthContext } from "../auth/auth.plugin.js";
import { countUnread, listNotifications, markAllRead, markRead } from "./notifications.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

const PRIVATE = "private, no-store";

export const notificationsRoutes: FastifyPluginAsyncZod<{ deps: { prisma: Db } }> = async (
  app,
  { deps },
) => {
  app.get(
    "/me/notifications",
    {
      preHandler: requireAuth,
      schema: {
        querystring: notificationsQuerySchema,
        response: { 200: notificationsResponseSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return listNotifications(deps.prisma, authOf(request).userId, request.query.before);
    },
  );

  // Contador do sino, consultado de tempos em tempos pelo painel.
  app.get(
    "/me/notifications/unread-count",
    { preHandler: requireAuth, schema: { response: { 200: unreadCountResponseSchema } } },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return { unreadCount: await countUnread(deps.prisma, authOf(request).userId) };
    },
  );

  app.post(
    "/me/notifications/:id/read",
    {
      preHandler: requireAuth,
      schema: { params: z.object({ id: z.uuid() }), response: { 200: unreadCountResponseSchema } },
    },
    async (request) => ({
      unreadCount: await markRead(deps.prisma, authOf(request).userId, request.params.id),
    }),
  );

  app.post(
    "/me/notifications/read-all",
    { preHandler: requireAuth, schema: { response: { 200: unreadCountResponseSchema } } },
    async (request) => ({
      unreadCount: await markAllRead(deps.prisma, authOf(request).userId),
    }),
  );
};
