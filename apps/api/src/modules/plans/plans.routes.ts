import {
  handleSchema,
  ownPlanSchema,
  ownPlansResponseSchema,
  planInputSchema,
  publicPlansResponseSchema,
} from "@pc/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { UnauthorizedError } from "../../shared/errors.js";
import { createIdempotency } from "../../shared/idempotency.js";
import { requestMeta, requireAuth, type AuthContext } from "../auth/auth.plugin.js";
import {
  createPlan,
  listOwnPlans,
  listPublicPlans,
  setPlanStatus,
  updatePlan,
  type PlanDeps,
} from "./plans.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

const idParams = z.object({ id: z.uuid() });
const PRIVATE = "private, no-store";
const WRITE_LIMIT = { rateLimit: { max: 60, timeWindow: "1 hour" } };

export const plansRoutes: FastifyPluginAsyncZod<{ deps: PlanDeps }> = async (app, { deps }) => {
  const idempotency = createIdempotency(deps.prisma);

  app.get(
    "/me/plans",
    { preHandler: requireAuth, schema: { response: { 200: ownPlansResponseSchema } } },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return listOwnPlans(deps, authOf(request));
    },
  );

  app.post(
    "/me/plans",
    {
      // Criação com chave de idempotência obrigatória (§10.8): repetir não cria outro plano.
      preHandler: [requireAuth, idempotency.preHandler],
      onSend: idempotency.onSend,
      config: WRITE_LIMIT,
      schema: { body: planInputSchema, response: { 201: ownPlanSchema } },
    },
    async (request, reply) => {
      const plan = await createPlan(deps, authOf(request), request.body, requestMeta(request));
      return reply.status(201).send(plan);
    },
  );

  app.put(
    "/me/plans/:id",
    {
      preHandler: requireAuth,
      config: WRITE_LIMIT,
      schema: { params: idParams, body: planInputSchema, response: { 200: ownPlanSchema } },
    },
    async (request) =>
      updatePlan(deps, authOf(request), request.params.id, request.body, requestMeta(request)),
  );

  for (const [path, status] of [
    ["deactivate", "INACTIVE"],
    ["activate", "ACTIVE"],
  ] as const) {
    app.post(
      `/me/plans/:id/${path}`,
      {
        preHandler: requireAuth,
        config: WRITE_LIMIT,
        schema: { params: idParams, response: { 200: ownPlanSchema } },
      },
      async (request) =>
        setPlanStatus(deps, authOf(request), request.params.id, status, requestMeta(request)),
    );
  }

  app.get(
    "/creators/:handle/plans",
    {
      schema: {
        params: z.object({ handle: handleSchema }),
        response: { 200: publicPlansResponseSchema },
      },
    },
    async (request, reply) => {
      // Igual para todos e sem dado pessoal: pode ficar em cache curto.
      void reply.header("cache-control", "public, max-age=60");
      return { plans: await listPublicPlans(deps, request.params.handle) };
    },
  );
};
