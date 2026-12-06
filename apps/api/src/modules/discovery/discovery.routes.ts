import { z } from "zod";
import {
  categorySchema,
  discoveryQuerySchema,
  discoveryResponseSchema,
  sitemapResponseSchema,
} from "@pc/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import {
  getCategory,
  searchCreators,
  sitemapEntries,
  type DiscoveryDeps,
} from "./discovery.service.js";

/** Respostas iguais para qualquer visitante (só dados públicos): cache curto permitido. */
const PUBLIC_CACHE = "public, max-age=60";

export const discoveryRoutes: FastifyPluginAsyncZod<{ deps: DiscoveryDeps }> = async (
  app,
  { deps },
) => {
  app.get(
    "/creators",
    {
      config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
      schema: { querystring: discoveryQuerySchema, response: { 200: discoveryResponseSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PUBLIC_CACHE);
      return searchCreators(deps, request.query);
    },
  );

  app.get(
    "/categories/:slug",
    {
      schema: {
        params: z.object({ slug: z.string().regex(/^[a-z0-9-]{1,60}$/) }),
        response: { 200: categorySchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", PUBLIC_CACHE);
      return getCategory(deps.prisma, request.params.slug);
    },
  );

  app.get(
    "/sitemap",
    { schema: { response: { 200: sitemapResponseSchema } } },
    async (_request, reply) => {
      void reply.header("cache-control", PUBLIC_CACHE);
      return sitemapEntries(deps.prisma);
    },
  );
};
