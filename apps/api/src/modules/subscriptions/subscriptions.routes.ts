import {
  checkoutInputSchema,
  checkoutSummarySchema,
  ownSubscriptionsResponseSchema,
  sandboxScenarioSchema,
  subscriptionDetailSchema,
} from "@pc/contracts";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { ProviderRequestError } from "../../providers/payments/index.js";
import { SandboxPaymentProvider } from "../../providers/payments/sandbox-payment-provider.js";
import { ConflictError, NotFoundError, UnauthorizedError } from "../../shared/errors.js";
import { createIdempotency } from "../../shared/idempotency.js";
import { requestMeta, requireAuth, type AuthContext } from "../auth/auth.plugin.js";
import { requestFirstChargeRefund } from "../refunds/refunds.service.js";
import {
  cancelSubscription,
  getCheckoutSummary,
  getOwnSubscription,
  listOwnSubscriptions,
  reactivateSubscription,
  startCheckout,
  type SubscriptionDeps,
} from "./subscriptions.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

const PRIVATE = "private, no-store";
const byUser = (request: FastifyRequest) => request.auth?.userId ?? request.ip;

/** Checkout tem limite próprio por usuário, contra teste de cartões (§10.4). */
const CHECKOUT_LIMIT = { rateLimit: { max: 10, timeWindow: "10 minutes", keyGenerator: byUser } };
const CHANGE_LIMIT = { rateLimit: { max: 20, timeWindow: "10 minutes", keyGenerator: byUser } };
const SIMULATE_LIMIT = { rateLimit: { max: 30, timeWindow: "10 minutes", keyGenerator: byUser } };

export const subscriptionsRoutes: FastifyPluginAsyncZod<{ deps: SubscriptionDeps }> = async (
  app,
  { deps },
) => {
  const idempotency = createIdempotency(deps.prisma);

  app.get(
    "/checkout/plans/:planId",
    {
      preHandler: requireAuth,
      schema: {
        params: z.object({ planId: z.uuid() }),
        response: { 200: checkoutSummarySchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return getCheckoutSummary(deps, authOf(request), request.params.planId);
    },
  );

  app.post(
    "/checkout",
    {
      // Chave obrigatória: clicar duas vezes ou a rede repetir não cria duas cobranças.
      preHandler: [requireAuth, idempotency.preHandler],
      onSend: idempotency.onSend,
      config: CHECKOUT_LIMIT,
      schema: { body: checkoutInputSchema, response: { 201: subscriptionDetailSchema } },
    },
    async (request, reply) => {
      const detail = await startCheckout(deps, authOf(request), request.body, requestMeta(request));
      void reply.header("cache-control", PRIVATE);
      return reply.status(201).send(detail);
    },
  );

  app.get(
    "/me/subscriptions",
    {
      preHandler: requireAuth,
      schema: { response: { 200: ownSubscriptionsResponseSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return { subscriptions: await listOwnSubscriptions(deps, authOf(request)) };
    },
  );

  // Cancelar vale para o fim do período já pago; reativar desfaz antes de o período acabar.
  app.post(
    "/me/subscriptions/:id/cancel",
    {
      preHandler: requireAuth,
      config: CHANGE_LIMIT,
      schema: { params: z.object({ id: z.uuid() }), response: { 200: subscriptionDetailSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return cancelSubscription(deps, authOf(request), request.params.id, requestMeta(request));
    },
  );

  app.post(
    "/me/subscriptions/:id/reactivate",
    {
      preHandler: requireAuth,
      config: CHANGE_LIMIT,
      schema: { params: z.object({ id: z.uuid() }), response: { 200: subscriptionDetailSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return reactivateSubscription(deps, authOf(request), request.params.id, requestMeta(request));
    },
  );

  // Reembolso integral da primeira cobrança dentro do prazo (D51). Encerra a assinatura.
  app.post(
    "/me/subscriptions/:id/refund",
    {
      preHandler: requireAuth,
      config: CHANGE_LIMIT,
      schema: { params: z.object({ id: z.uuid() }), response: { 200: subscriptionDetailSchema } },
    },
    async (request, reply) => {
      const auth = authOf(request);
      await requestFirstChargeRefund(deps, auth, request.params.id, requestMeta(request));
      void reply.header("cache-control", PRIVATE);
      return getOwnSubscription(deps, auth, request.params.id);
    },
  );

  app.get(
    "/me/subscriptions/:id",
    {
      preHandler: requireAuth,
      schema: {
        params: z.object({ id: z.uuid() }),
        response: { 200: subscriptionDetailSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return getOwnSubscription(deps, authOf(request), request.params.id);
    },
  );

  // Só no ambiente de teste: o próprio pagador simula o que o provedor faria (§10.2).
  // Fora do sandbox a rota responde 404, como se não existisse.
  app.post(
    "/sandbox/payments/:paymentId/simulate",
    {
      preHandler: requireAuth,
      config: SIMULATE_LIMIT,
      schema: {
        params: z.object({ paymentId: z.uuid() }),
        body: z.object({ scenario: sandboxScenarioSchema }),
        response: { 202: z.object({ accepted: z.literal(true) }) },
      },
    },
    async (request, reply) => {
      const provider = deps.provider;
      if (!(provider instanceof SandboxPaymentProvider) || !provider.sandbox) {
        throw new NotFoundError();
      }
      const payment = await deps.prisma.payment.findFirst({
        where: { id: request.params.paymentId, payerUserId: authOf(request).userId, isTest: true },
        select: { providerChargeId: true, status: true },
      });
      if (!payment?.providerChargeId) throw new NotFoundError();
      // Contestação só de pagamento confirmado; os outros cenários, só de cobrança pendente.
      const expected = request.body.scenario === "chargeback" ? "CONFIRMED" : "PENDING";
      if (payment.status !== expected) {
        throw new ConflictError(
          expected === "PENDING"
            ? "Esta cobrança não está pendente."
            : "Só pagamento confirmado pode ser contestado.",
        );
      }
      try {
        await provider.simulate(payment.providerChargeId, request.body.scenario);
      } catch (error) {
        if (error instanceof ProviderRequestError) throw new ConflictError(error.message);
        throw error;
      }
      return reply.status(202).send({ accepted: true });
    },
  );
};
