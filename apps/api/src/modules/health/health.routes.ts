import { z } from "zod";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";

/** Uma checagem de prontidão: resolve se o recurso está acessível, rejeita caso contrário. */
export type ReadinessCheck = () => Promise<void>;

export interface HealthRoutesOptions {
  /** Ex.: { database: ..., queue: ... }. */
  readinessChecks: Record<string, ReadinessCheck>;
  /** Tempo máximo de cada checagem. */
  readinessTimeoutMs?: number;
}

const checkResult = z.enum(["ok", "fail"]);

function withTimeout(check: ReadinessCheck, timeoutMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timeout após ${timeoutMs} ms`)), timeoutMs);
  });
  return Promise.race([check(), timeout]).finally(() => clearTimeout(timer));
}

/**
 * /health — liveness: o processo está de pé (não toca em dependências).
 * /ready  — readiness: todas as dependências respondem; 503 caso contrário (§17).
 */
export const healthRoutes: FastifyPluginAsyncZod<HealthRoutesOptions> = async (app, options) => {
  const timeoutMs = options.readinessTimeoutMs ?? 2000;

  app.get(
    "/health",
    {
      config: { rateLimit: false },
      schema: { hide: true, response: { 200: z.object({ status: z.literal("ok") }) } },
    },
    async () => ({ status: "ok" as const }),
  );

  app.get(
    "/ready",
    {
      config: { rateLimit: false },
      schema: {
        hide: true,
        response: {
          200: z.object({ status: z.literal("ready"), checks: z.record(z.string(), checkResult) }),
          503: z.object({
            status: z.literal("not_ready"),
            checks: z.record(z.string(), checkResult),
          }),
        },
      },
    },
    async (request, reply) => {
      const entries = Object.entries(options.readinessChecks);
      const results = await Promise.allSettled(
        entries.map(([, check]) => withTimeout(check, timeoutMs)),
      );
      const checks: Record<string, "ok" | "fail"> = {};
      results.forEach((result, index) => {
        const name = entries[index]?.[0] ?? `check_${index}`;
        checks[name] = result.status === "fulfilled" ? "ok" : "fail";
        if (result.status === "rejected") {
          request.log.warn({ check: name, err: result.reason }, "readiness check failed");
        }
      });
      const ready = results.every((result) => result.status === "fulfilled");
      if (!ready) return reply.status(503).send({ status: "not_ready" as const, checks });
      return { status: "ready" as const, checks };
    },
  );
};
