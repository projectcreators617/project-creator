import {
  adminUserDetailSchema,
  adminUsersQuerySchema,
  adminUsersResponseSchema,
  adminUserStatusInputSchema,
} from "@pc/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { UnauthorizedError } from "../../shared/errors.js";
import { requestMeta, requireAdmin, requirePermission } from "../auth/auth.plugin.js";
import type { SubscriptionDeps } from "../subscriptions/subscriptions.service.js";
import { getAdminUser, listAdminUsers, setAdminUserStatus } from "./admin-users.service.js";

const PRIVATE = "private, no-store";
const idParams = z.object({ id: z.uuid() });

/** Usuários e criadores (§4.4, ADR 0029): toda a administração consulta; moderação decide. */
export const adminUsersRoutes: FastifyPluginAsyncZod<{ deps: SubscriptionDeps }> = async (
  app,
  { deps },
) => {
  app.get(
    "/admin/users",
    {
      preHandler: requireAdmin,
      schema: { querystring: adminUsersQuerySchema, response: { 200: adminUsersResponseSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return listAdminUsers(deps, request.query);
    },
  );

  app.get(
    "/admin/users/:id",
    {
      preHandler: requireAdmin,
      schema: { params: idParams, response: { 200: adminUserDetailSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return getAdminUser(deps, request.params.id);
    },
  );

  app.post(
    "/admin/users/:id/status",
    {
      preHandler: requirePermission("moderation.act"),
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        params: idParams,
        body: adminUserStatusInputSchema,
        response: { 200: adminUserDetailSchema },
      },
    },
    async (request, reply) => {
      if (!request.auth) throw new UnauthorizedError();
      void reply.header("cache-control", PRIVATE);
      return setAdminUserStatus(
        deps,
        request.auth,
        request.params.id,
        request.body,
        requestMeta(request),
      );
    },
  );
};
