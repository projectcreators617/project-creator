import {
  adminCommissionResponseSchema,
  adminCreatorCommissionResponseSchema,
  creatorCommissionInputSchema,
  globalCommissionInputSchema,
  handleSchema,
} from "@pc/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { UnauthorizedError } from "../../shared/errors.js";
import {
  requestMeta,
  requireAdmin,
  requirePermission,
  type AuthContext,
} from "../auth/auth.plugin.js";
import {
  getAdminCommission,
  getAdminCreatorCommission,
  setCreatorCommission,
  setGlobalCommission,
  type CommissionDeps,
} from "./commission.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

const PRIVATE = "private, no-store";
const WRITE_LIMIT = { rateLimit: { max: 30, timeWindow: "1 hour" } };
const handleParams = z.object({ handle: handleSchema });

/** Comissão (D30): administração lê; só SUPER_ADMIN altera (§4.4). */
export const commissionRoutes: FastifyPluginAsyncZod<{ deps: CommissionDeps }> = async (
  app,
  { deps },
) => {
  app.get(
    "/admin/commission",
    { preHandler: requireAdmin, schema: { response: { 200: adminCommissionResponseSchema } } },
    async (_request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return getAdminCommission(deps.prisma);
    },
  );

  app.put(
    "/admin/commission/global",
    {
      preHandler: requirePermission("settings.manage"),
      config: WRITE_LIMIT,
      schema: {
        body: globalCommissionInputSchema,
        response: { 200: adminCommissionResponseSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return setGlobalCommission(deps, authOf(request), request.body, requestMeta(request));
    },
  );

  app.get(
    "/admin/commission/creators/:handle",
    {
      preHandler: requireAdmin,
      schema: { params: handleParams, response: { 200: adminCreatorCommissionResponseSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return getAdminCreatorCommission(deps.prisma, request.params.handle);
    },
  );

  app.put(
    "/admin/commission/creators/:handle",
    {
      preHandler: requirePermission("settings.manage"),
      config: WRITE_LIMIT,
      schema: {
        params: handleParams,
        body: creatorCommissionInputSchema,
        response: { 200: adminCreatorCommissionResponseSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return setCreatorCommission(
        deps,
        authOf(request),
        request.params.handle,
        request.body,
        requestMeta(request),
      );
    },
  );
};
