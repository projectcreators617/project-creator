import { staffListResponseSchema, staffMemberSchema, staffUpdateInputSchema } from "@pc/contracts";
import type { PrismaClient } from "@pc/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { UnauthorizedError } from "../../shared/errors.js";
import { requestMeta, requirePermission } from "../auth/auth.plugin.js";
import { listStaff, updateStaff } from "./staff.service.js";

const PRIVATE = "private, no-store";

/** Equipe administrativa (§4.4, ADR 0028): só SUPER_ADMIN, com 2FA. */
export const staffRoutes: FastifyPluginAsyncZod<{ deps: { prisma: PrismaClient } }> = async (
  app,
  { deps },
) => {
  app.get(
    "/admin/staff",
    {
      preHandler: requirePermission("staff.manage"),
      schema: { response: { 200: staffListResponseSchema } },
    },
    async (_request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return listStaff(deps.prisma);
    },
  );

  app.put(
    "/admin/staff",
    {
      preHandler: requirePermission("staff.manage"),
      config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
      schema: { body: staffUpdateInputSchema, response: { 200: staffMemberSchema } },
    },
    async (request, reply) => {
      if (!request.auth) throw new UnauthorizedError();
      void reply.header("cache-control", PRIVATE);
      return updateStaff(deps.prisma, request.auth, request.body, requestMeta(request));
    },
  );
};
