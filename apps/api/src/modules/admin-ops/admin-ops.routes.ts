import {
  adminMetricsQuerySchema,
  adminMetricsSchema,
  auditQuerySchema,
  auditResponseSchema,
  adminSubscriptionDetailSchema,
  adminSubscriptionsQuerySchema,
  adminSubscriptionsResponseSchema,
  failedJobsResponseSchema,
  retryJobInputSchema,
  retryJobResponseSchema,
} from "@pc/contracts";
import type { PrismaClient } from "@pc/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { PgBoss } from "pg-boss";
import { z } from "zod";
import { UnauthorizedError } from "../../shared/errors.js";
import { requestMeta, requireAdmin, requirePermission } from "../auth/auth.plugin.js";
import { getAdminMetrics } from "./admin-metrics.service.js";
import { getAdminSubscription, listAdminSubscriptions } from "./admin-subscriptions.service.js";
import { listAudit } from "./audit-view.service.js";
import { listFailedJobs, retryFailedJob } from "./failed-jobs.service.js";

const PRIVATE = "private, no-store";
const idParams = z.object({ id: z.uuid() });

/**
 * Assinaturas (consulta de toda a administração) e jobs com falha (consulta de toda a
 * administração; nova tentativa só do super administrador, por mexer na operação). ADR 0031.
 */
export const adminOpsRoutes: FastifyPluginAsyncZod<{
  deps: { prisma: PrismaClient; boss: PgBoss };
}> = async (app, { deps }) => {
  app.get(
    "/admin/subscriptions",
    {
      preHandler: requireAdmin,
      schema: {
        querystring: adminSubscriptionsQuerySchema,
        response: { 200: adminSubscriptionsResponseSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return listAdminSubscriptions(deps.prisma, request.query);
    },
  );

  app.get(
    "/admin/subscriptions/:id",
    {
      preHandler: requireAdmin,
      schema: { params: idParams, response: { 200: adminSubscriptionDetailSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return getAdminSubscription(deps.prisma, request.params.id);
    },
  );

  app.get(
    "/admin/jobs/failed",
    { preHandler: requireAdmin, schema: { response: { 200: failedJobsResponseSchema } } },
    async (_request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return listFailedJobs(deps.boss);
    },
  );

  app.post(
    "/admin/jobs/:id/retry",
    {
      preHandler: requirePermission("settings.manage"),
      config: { rateLimit: { max: 60, timeWindow: "1 hour" } },
      schema: {
        params: idParams,
        body: retryJobInputSchema,
        response: { 200: retryJobResponseSchema },
      },
    },
    async (request, reply) => {
      if (!request.auth) throw new UnauthorizedError();
      void reply.header("cache-control", PRIVATE);
      return retryFailedJob(
        deps.boss,
        deps.prisma,
        request.auth.userId,
        request.body.queue,
        request.params.id,
        requestMeta(request),
      );
    },
  );

  app.get(
    "/admin/metrics",
    {
      preHandler: requireAdmin,
      schema: { querystring: adminMetricsQuerySchema, response: { 200: adminMetricsSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return getAdminMetrics(deps.prisma, request.query);
    },
  );

  // Auditoria tem IP e navegador de todo mundo: só super administrador (ADR 0032).
  app.get(
    "/admin/audit",
    {
      preHandler: requirePermission("settings.manage"),
      schema: { querystring: auditQuerySchema, response: { 200: auditResponseSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return listAudit(deps.prisma, request.query);
    },
  );
};
