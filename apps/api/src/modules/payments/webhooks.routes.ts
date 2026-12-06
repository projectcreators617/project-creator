import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { NotFoundError, UnauthorizedError } from "../../shared/errors.js";
import { ingestWebhook, type WebhookDeps } from "./webhooks.service.js";

/** Avisos são pequenos; corpo maior é recusado antes de qualquer leitura. */
const MAX_BODY_BYTES = 64 * 1024;

/**
 * Recebe avisos do provedor de pagamento. Sem sessão e sem CSRF (quem chama é o servidor do
 * provedor): a autenticação é a assinatura. Plugin próprio para ler o corpo cru, sem que o
 * JSON seja interpretado antes da conferência.
 */
export const paymentWebhookRoutes: FastifyPluginAsync<{ deps: WebhookDeps }> = async (
  app,
  { deps },
) => {
  app.addContentTypeParser(
    "application/json",
    { parseAs: "string", bodyLimit: MAX_BODY_BYTES },
    (_request, body, done) => done(null, body),
  );

  app.post(
    "/webhooks/payments/:provider",
    {
      config: { rateLimit: { max: 600, timeWindow: "1 minute" } },
      schema: {
        params: z.object({ provider: z.string().max(40) }),
      },
    },
    async (request, reply) => {
      const { provider } = request.params as { provider: string };
      if (provider !== deps.provider.name) throw new NotFoundError();
      const raw = typeof request.body === "string" ? request.body : "";
      const result = await ingestWebhook(deps, raw, request.headers);
      if (!result.accepted) {
        request.log.warn({ reason: result.reason }, "aviso de pagamento recusado");
        throw new UnauthorizedError();
      }
      void reply.header("cache-control", "no-store");
      return { received: true };
    },
  );
};
