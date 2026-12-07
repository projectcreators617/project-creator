import {
  adminPaymentSchema,
  adminPaymentsQuerySchema,
  adminPaymentsResponseSchema,
  adminRefundInputSchema,
  reconciliationIssuesResponseSchema,
  reconciliationQuerySchema,
  resolveIssueInputSchema,
} from "@pc/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { NotFoundError, UnauthorizedError } from "../../shared/errors.js";
import {
  requestMeta,
  requireAdmin,
  requirePermission,
  type AuthContext,
} from "../auth/auth.plugin.js";
import {
  listIssues,
  resolveIssue,
  runReconciliation,
} from "../reconciliation/reconciliation.service.js";
import { recordAudit } from "../audit/audit.service.js";
import { getAdminPayment, listAdminPayments } from "./admin-payments.service.js";
import { adminRefundPayment, type RefundDeps } from "./refunds.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

const PRIVATE = "private, no-store";
const WRITE_LIMIT = { rateLimit: { max: 30, timeWindow: "1 hour" } };
const idParams = z.object({ id: z.uuid() });

/**
 * Financeiro na administração (§4.4, §10.9): ADMIN consulta; reembolsar, resolver
 * divergência e rodar a conciliação na hora são do SUPER_ADMIN. Todas com 2FA.
 */
export const adminFinanceRoutes: FastifyPluginAsyncZod<{ deps: RefundDeps }> = async (
  app,
  { deps },
) => {
  app.get(
    "/admin/payments",
    {
      preHandler: requireAdmin,
      schema: {
        querystring: adminPaymentsQuerySchema,
        response: { 200: adminPaymentsResponseSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return listAdminPayments(deps.prisma, request.query);
    },
  );

  app.post(
    "/admin/payments/:id/refund",
    {
      preHandler: requirePermission("finance.act"),
      config: WRITE_LIMIT,
      schema: {
        params: idParams,
        body: adminRefundInputSchema,
        response: { 200: adminPaymentSchema },
      },
    },
    async (request, reply) => {
      await adminRefundPayment(
        deps,
        authOf(request),
        request.params.id,
        request.body.note,
        requestMeta(request),
      );
      const payment = await getAdminPayment(deps.prisma, request.params.id);
      if (!payment) throw new NotFoundError();
      void reply.header("cache-control", PRIVATE);
      return payment;
    },
  );

  app.get(
    "/admin/reconciliation",
    {
      preHandler: requireAdmin,
      schema: {
        querystring: reconciliationQuerySchema,
        response: { 200: reconciliationIssuesResponseSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return { issues: await listIssues(deps.prisma, request.query.status) };
    },
  );

  app.post(
    "/admin/reconciliation/:id/resolve",
    {
      preHandler: requirePermission("finance.act"),
      config: WRITE_LIMIT,
      schema: { params: idParams, body: resolveIssueInputSchema, response: { 204: z.null() } },
    },
    async (request, reply) => {
      await resolveIssue(
        deps.prisma,
        authOf(request),
        request.params.id,
        request.body.note,
        requestMeta(request),
      );
      return reply.status(204).send(null);
    },
  );

  // A mesma conferência do job diário, sob demanda (ex.: depois de corrigir algo no provedor).
  app.post(
    "/admin/reconciliation/run",
    {
      preHandler: requirePermission("finance.act"),
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        response: {
          200: z.object({ checked: z.number(), fixed: z.number(), issues: z.number() }),
        },
      },
    },
    async (request, reply) => {
      if (!request.auth) throw new UnauthorizedError();
      void reply.header("cache-control", PRIVATE);
      const report = await runReconciliation(deps);
      // Ação manual da equipe: auditada como toda ação administrativa (§4.4).
      await recordAudit(
        deps.prisma,
        {
          action: "reconciliation.run.manual",
          actorType: "ADMIN",
          actorUserId: request.auth.userId,
          resourceType: "Reconciliation",
          after: { ...report },
        },
        requestMeta(request),
      );
      return report;
    },
  );
};
