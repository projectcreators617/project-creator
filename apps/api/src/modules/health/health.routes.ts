import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";

/**
 * Liveness: responde se o processo está de pé. Não toca em banco nem fila.
 * A prontidão (/ready: banco e fila acessíveis) entra junto com o banco (tarefa 5).
 */
export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    "/health",
    {
      config: { rateLimit: false },
      schema: {
        hide: true,
        response: { 200: z.object({ status: z.literal("ok") }) },
      },
    },
    async () => ({ status: "ok" as const }),
  );
};
