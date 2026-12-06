import { kycSandboxDecisionRequestSchema, kycStatusResponseSchema } from "@pc/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { UnauthorizedError } from "../../shared/errors.js";
import { requestMeta, requireAuth, type AuthContext } from "../auth/auth.plugin.js";
import { decideSandboxKyc, getKycStatus, startKyc, type KycDeps } from "./kyc.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

export const kycRoutes: FastifyPluginAsyncZod<{ deps: KycDeps }> = async (app, { deps }) => {
  app.get(
    "/me/creator/kyc",
    { preHandler: requireAuth, schema: { response: { 200: kycStatusResponseSchema } } },
    async (request) => getKycStatus(deps, authOf(request)),
  );

  app.post(
    "/me/creator/kyc",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: { response: { 200: kycStatusResponseSchema } },
    },
    async (request) => startKyc(deps, authOf(request), requestMeta(request)),
  );

  // Simulador do sandbox (D66). Com o provedor real, o resultado chega por webhook.
  app.post(
    "/me/creator/kyc/sandbox-decision",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
      schema: {
        body: kycSandboxDecisionRequestSchema,
        response: { 200: kycStatusResponseSchema },
      },
    },
    async (request) => decideSandboxKyc(deps, authOf(request), request.body.decision),
  );
};
