import {
  adminReportsQuerySchema,
  adminReportsResponseSchema,
  createReportRequestSchema,
  createReportResponseSchema,
  myReportsResponseSchema,
  reportDecisionInputSchema,
  reportDecisionResponseSchema,
  adminAppealsQuerySchema,
  adminAppealsResponseSchema,
  appealDecisionInputSchema,
  appealInputSchema,
  removedPostsResponseSchema,
} from "@pc/contracts";
import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { PrismaClient } from "@pc/db";
import { UnauthorizedError } from "../../shared/errors.js";
import {
  requestMeta,
  requireAdmin,
  requireAuth,
  requirePermission,
  type AuthContext,
} from "../auth/auth.plugin.js";
import { decideReport } from "./moderation.service.js";
import { createAppeal, decideAppeal, listAppeals, listRemovedPosts } from "./appeals.service.js";
import { createReport, listMyReports, listReportsForReview } from "./reports.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

export const reportsRoutes: FastifyPluginAsyncZod<{ deps: { prisma: PrismaClient } }> = async (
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

  app.post(
    "/admin/reports/:id/decision",
    {
      preHandler: requirePermission("moderation.act"),
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: {
        params: z.object({ id: z.uuid() }),
        body: reportDecisionInputSchema,
        response: { 200: reportDecisionResponseSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", "private, no-store");
      return decideReport(
        deps.prisma,
        authOf(request),
        request.params.id,
        request.body,
        requestMeta(request),
      );
    },
  );

  // --- Contestação de retirada (§15.2) ---

  app.get(
    "/me/creator/removed-posts",
    { preHandler: requireAuth, schema: { response: { 200: removedPostsResponseSchema } } },
    async (request, reply) => {
      void reply.header("cache-control", "private, no-store");
      return { posts: await listRemovedPosts(deps.prisma, authOf(request)) };
    },
  );

  app.post(
    "/me/creator/removed-posts/:reportId/appeal",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        params: z.object({ reportId: z.uuid() }),
        body: appealInputSchema,
        response: { 201: removedPostsResponseSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", "private, no-store");
      const posts = await createAppeal(
        deps.prisma,
        authOf(request),
        request.params.reportId,
        request.body,
        requestMeta(request),
      );
      return reply.code(201).send({ posts });
    },
  );

  app.get(
    "/admin/appeals",
    {
      preHandler: requireAdmin,
      schema: {
        querystring: adminAppealsQuerySchema,
        response: { 200: adminAppealsResponseSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", "private, no-store");
      return { appeals: await listAppeals(deps.prisma, authOf(request), request.query.status) };
    },
  );

  app.post(
    "/admin/appeals/:id/decision",
    {
      preHandler: requirePermission("moderation.act"),
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: { params: z.object({ id: z.uuid() }), body: appealDecisionInputSchema },
    },
    async (request, reply) => {
      await decideAppeal(
        deps.prisma,
        authOf(request),
        request.params.id,
        request.body,
        requestMeta(request),
      );
      return reply.code(204).send();
    },
  );
};
