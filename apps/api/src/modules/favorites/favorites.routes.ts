import { z } from "zod";
import { favoriteStatusSchema, favoritesQuerySchema, favoritesResponseSchema } from "@pc/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { UnauthorizedError } from "../../shared/errors.js";
import { requireAuth, type AuthContext } from "../auth/auth.plugin.js";
import {
  addFavorite,
  isFavorite,
  listFavorites,
  removeFavorite,
  type FavoritesDeps,
} from "./favorites.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

const handleParams = z.object({ handle: z.string().regex(/^[A-Za-z0-9_]{3,30}$/) });
const PRIVATE = "private, no-store";

export const favoritesRoutes: FastifyPluginAsyncZod<{ deps: FavoritesDeps }> = async (
  app,
  { deps },
) => {
  app.get(
    "/me/favorites",
    {
      preHandler: requireAuth,
      schema: { querystring: favoritesQuerySchema, response: { 200: favoritesResponseSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return listFavorites(deps, authOf(request).userId, request.query.page);
    },
  );

  app.get(
    "/me/favorites/:handle",
    {
      preHandler: requireAuth,
      schema: { params: handleParams, response: { 200: favoriteStatusSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return {
        favorited: await isFavorite(deps.prisma, authOf(request).userId, request.params.handle),
      };
    },
  );

  app.put(
    "/me/favorites/:handle",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: { params: handleParams, response: { 200: favoriteStatusSchema } },
    },
    async (request) => {
      await addFavorite(deps.prisma, authOf(request).userId, request.params.handle);
      return { favorited: true };
    },
  );

  app.delete(
    "/me/favorites/:handle",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: { params: handleParams, response: { 200: favoriteStatusSchema } },
    },
    async (request) => {
      await removeFavorite(deps.prisma, authOf(request).userId, request.params.handle);
      return { favorited: false };
    },
  );
};
