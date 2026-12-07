import {
  adminPayoutRejectInputSchema,
  adminPayoutSchema,
  adminPayoutsQuerySchema,
  adminPayoutsResponseSchema,
  creatorFinanceSchema,
  creatorMetricsQuerySchema,
  creatorMetricsSchema,
  payoutAccountInputSchema,
  payoutRequestInputSchema,
  statementQuerySchema,
  statementResponseSchema,
} from "@pc/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { UnauthorizedError } from "../../shared/errors.js";
import { createIdempotency } from "../../shared/idempotency.js";
import {
  requestMeta,
  requireAdmin,
  requirePermission,
  requireAuth,
  type AuthContext,
} from "../auth/auth.plugin.js";
import { getCreatorMetrics, getCreatorStatement } from "./creator-metrics.service.js";
import {
  approvePayout,
  getCreatorFinance,
  listAdminPayouts,
  rejectPayout,
  requestPayout,
  savePayoutAccount,
  type PayoutDeps,
} from "./payouts.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

const PRIVATE = "private, no-store";
const MONEY_LIMIT = { rateLimit: { max: 10, timeWindow: "1 hour" } };
const ADMIN_LIMIT = { rateLimit: { max: 60, timeWindow: "1 hour" } };
const idParams = z.object({ id: z.uuid() });

/**
 * Saldos e repasses (§10.7). Criador: só os próprios dados, sempre com o código do segundo
 * fator para mexer em dinheiro ou chave Pix. Administração: ADMIN consulta; aprovar e recusar
 * é do SUPER_ADMIN (o papel FINANCE chega na Fase 4), nunca o próprio repasse.
 */
export const payoutsRoutes: FastifyPluginAsyncZod<{ deps: PayoutDeps }> = async (app, { deps }) => {
  const idempotency = createIdempotency(deps.prisma);

  app.get(
    "/me/creator/finance",
    { preHandler: requireAuth, schema: { response: { 200: creatorFinanceSchema } } },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return getCreatorFinance(deps, authOf(request));
    },
  );

  app.get(
    "/me/creator/metrics",
    {
      preHandler: requireAuth,
      schema: { querystring: creatorMetricsQuerySchema, response: { 200: creatorMetricsSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return getCreatorMetrics(deps.prisma, authOf(request), Number(request.query.days));
    },
  );

  app.get(
    "/me/creator/statement",
    {
      preHandler: requireAuth,
      schema: { querystring: statementQuerySchema, response: { 200: statementResponseSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return getCreatorStatement(deps.prisma, authOf(request), request.query.cursor);
    },
  );

  app.put(
    "/me/creator/payout-account",
    {
      preHandler: requireAuth,
      config: MONEY_LIMIT,
      schema: { body: payoutAccountInputSchema, response: { 200: creatorFinanceSchema } },
    },
    async (request) => savePayoutAccount(deps, authOf(request), request.body, requestMeta(request)),
  );

  app.post(
    "/me/creator/payouts",
    {
      preHandler: [requireAuth, idempotency.preHandler],
      onSend: idempotency.onSend,
      config: MONEY_LIMIT,
      schema: { body: payoutRequestInputSchema, response: { 201: creatorFinanceSchema } },
    },
    async (request, reply) => {
      const finance = await requestPayout(
        deps,
        authOf(request),
        request.body,
        requestMeta(request),
      );
      return reply.status(201).send(finance);
    },
  );

  app.get(
    "/admin/payouts",
    {
      preHandler: requireAdmin,
      schema: {
        querystring: adminPayoutsQuerySchema,
        response: { 200: adminPayoutsResponseSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return listAdminPayouts(deps.prisma, request.query.status);
    },
  );

  app.post(
    "/admin/payouts/:id/approve",
    {
      preHandler: requirePermission("finance.act"),
      config: ADMIN_LIMIT,
      schema: { params: idParams, response: { 200: adminPayoutSchema } },
    },
    async (request) =>
      approvePayout(deps, authOf(request), request.params.id, requestMeta(request)),
  );

  app.post(
    "/admin/payouts/:id/reject",
    {
      preHandler: requirePermission("finance.act"),
      config: ADMIN_LIMIT,
      schema: {
        params: idParams,
        body: adminPayoutRejectInputSchema,
        response: { 200: adminPayoutSchema },
      },
    },
    async (request) =>
      rejectPayout(
        deps,
        authOf(request),
        request.params.id,
        request.body.reason,
        requestMeta(request),
      ),
  );
};
