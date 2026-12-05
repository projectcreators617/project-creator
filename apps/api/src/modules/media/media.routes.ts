import {
  mediaAssetSchema,
  mediaUrlQuerySchema,
  mediaUrlResponseSchema,
  messageResponseSchema,
  uploadRequestSchema,
  uploadResponseSchema,
} from "@pc/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { UnauthorizedError } from "../../shared/errors.js";
import { requestMeta, requireAuth, type AuthContext } from "../auth/auth.plugin.js";
import {
  completeUpload,
  deleteMedia,
  getOwnMedia,
  ownMediaUrl,
  requestUpload,
  type MediaDeps,
} from "./media.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

const idParams = z.object({ id: z.uuid() });

export const mediaRoutes: FastifyPluginAsyncZod<{ deps: MediaDeps }> = async (app, { deps }) => {
  app.post(
    "/media/uploads",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: { body: uploadRequestSchema, response: { 201: uploadResponseSchema } },
    },
    async (request, reply) =>
      reply.code(201).send(await requestUpload(deps, authOf(request), request.body)),
  );

  app.post(
    "/media/:id/complete",
    {
      preHandler: requireAuth,
      schema: { params: idParams, response: { 200: mediaAssetSchema } },
    },
    async (request) => completeUpload(deps, authOf(request), request.params.id),
  );

  app.get(
    "/media/:id",
    {
      preHandler: requireAuth,
      schema: { params: idParams, response: { 200: mediaAssetSchema } },
    },
    async (request) => getOwnMedia(deps.prisma, authOf(request), request.params.id),
  );

  app.get(
    "/media/:id/url",
    {
      preHandler: requireAuth,
      schema: {
        params: idParams,
        querystring: mediaUrlQuerySchema,
        response: { 200: mediaUrlResponseSchema },
      },
    },
    async (request) => ownMediaUrl(deps, authOf(request), request.params.id, request.query.variant),
  );

  app.delete(
    "/media/:id",
    {
      preHandler: requireAuth,
      schema: { params: idParams, response: { 200: messageResponseSchema } },
    },
    async (request) => {
      await deleteMedia(deps, authOf(request), request.params.id, requestMeta(request));
      return { message: "Arquivo apagado." };
    },
  );
};
