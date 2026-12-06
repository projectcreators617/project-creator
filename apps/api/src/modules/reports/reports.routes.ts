import {
  adminReportsQuerySchema,
  adminReportsResponseSchema,
  createReportRequestSchema,
  createReportResponseSchema,
  myReportsResponseSchema,
} from "@pc/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { Db } from "../../shared/db.js";
import { UnauthorizedError } from "../../shared/errors.js";
import { requestMeta, requireAdmin, requireAuth, type AuthContext } from "../auth/auth.plugin.js";
import { createReport, listMyReports, listReportsForReview } from "./reports.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

export const reportsRoutes: FastifyPluginAsyncZod<{ deps: { prisma: Db } }> = async (
  app,
  { deps },
) => {
  // Aberta a visitantes (§15.3), com limite mais rígido por IP (§13).
  app.post(
    "/reports",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        body: createReportRequestSchema,
        response: { 201: createReportResponseSchema },
      },
    },
    async (request, reply) => {
      const result = await createReport(deps, request.auth, request.body, requestMeta(request));
      return reply.status(201).send(result);
    },
  );

  app.get(
    "/me/reports",
    { preHandler: requireAuth, schema: { response: { 200: myReportsResponseSchema } } },
    async (request, reply) => {
      void reply.header("cache-control", "private, no-store");
      return listMyReports(deps.prisma, authOf(request).userId);
    },
  );

  app.get(
    "/admin/reports",
    {
      preHandler: requireAdmin,
      schema: {
        querystring: adminReportsQuerySchema,
        response: { 200: adminReportsResponseSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", "private, no-store");
      return listReportsForReview(deps.prisma, request.query.status);
    },
  );
};
