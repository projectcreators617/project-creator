import {
  acceptContentPolicyRequestSchema,
  contentPolicyStatusSchema,
  creatorPostsQuerySchema,
  createParticipantRequestSchema,
  creatorPostsResponseSchema,
  handleSchema,
  mediaUrlQuerySchema,
  mediaUrlResponseSchema,
  messageResponseSchema,
  ownPostSchema,
  ownPostsQuerySchema,
  ownPostsResponseSchema,
  participantSchema,
  participantsResponseSchema,
  postInputSchema,
  publicPostSchema,
  publishPostRequestSchema,
  revokeParticipantResponseSchema,
} from "@pc/contracts";
import type { FastifyRequest } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { NotFoundError, UnauthorizedError } from "../../shared/errors.js";
import { requestMeta, requireAuth, type AuthContext } from "../auth/auth.plugin.js";
import { createParticipant, listParticipants, revokeParticipant } from "./participants.service.js";
import { getPublicPost, listCreatorPosts, postMediaUrl, type AccessDeps } from "./posts.access.js";
import {
  acceptContentPolicy,
  archivePost,
  createPost,
  deletePost,
  getContentPolicyStatus,
  getOwnPost,
  listOwnPosts,
  publishPost,
  unarchivePost,
  unschedulePost,
  updatePost,
} from "./posts.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

const idParams = z.object({ id: z.uuid() });

/** Limites das rotas do criador logado contam por usuário, não por IP. */
const byUser = (request: FastifyRequest) => request.auth?.userId ?? request.ip;

export const postsRoutes: FastifyPluginAsyncZod<{ deps: AccessDeps }> = async (app, { deps }) => {
  // --- Política de Conteúdo ---------------------------------------------------------------

  app.get(
    "/me/content-policy",
    { preHandler: requireAuth, schema: { response: { 200: contentPolicyStatusSchema } } },
    async (request) => getContentPolicyStatus(deps.prisma, authOf(request)),
  );

  app.post(
    "/me/content-policy/accept",
    {
      preHandler: requireAuth,
      schema: {
        body: acceptContentPolicyRequestSchema,
        response: { 200: contentPolicyStatusSchema },
      },
    },
    async (request) =>
      acceptContentPolicy(deps.prisma, authOf(request), request.body.version, requestMeta(request)),
  );

  // --- Pessoas que aparecem no conteúdo (§15.1) -------------------------------------------

  app.get(
    "/me/participants",
    { preHandler: requireAuth, schema: { response: { 200: participantsResponseSchema } } },
    async (request) => ({ participants: await listParticipants(deps.prisma, authOf(request)) }),
  );

  app.post(
    "/me/participants",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 60, timeWindow: "1 hour", keyGenerator: byUser } },
      schema: { body: createParticipantRequestSchema, response: { 201: participantSchema } },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(
          await createParticipant(deps.prisma, authOf(request), request.body, requestMeta(request)),
        ),
  );

  app.post(
    "/me/participants/:id/revoke",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 60, timeWindow: "1 hour", keyGenerator: byUser } },
      schema: { params: idParams, response: { 200: revokeParticipantResponseSchema } },
    },
    async (request) =>
      revokeParticipant(deps.prisma, authOf(request), request.params.id, requestMeta(request)),
  );

  // --- Posts do criador -------------------------------------------------------------------

  app.get(
    "/me/posts",
    {
      preHandler: requireAuth,
      schema: { querystring: ownPostsQuerySchema, response: { 200: ownPostsResponseSchema } },
    },
    async (request) => ({
      posts: await listOwnPosts(deps, authOf(request), request.query.status),
    }),
  );

  app.post(
    "/me/posts",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 120, timeWindow: "1 hour" } },
      schema: { body: postInputSchema, response: { 201: ownPostSchema } },
    },
    async (request, reply) =>
      reply
        .code(201)
        .send(await createPost(deps, authOf(request), request.body, requestMeta(request))),
  );

  app.get(
    "/me/posts/:id",
    { preHandler: requireAuth, schema: { params: idParams, response: { 200: ownPostSchema } } },
    async (request) => getOwnPost(deps, authOf(request), request.params.id),
  );

  app.put(
    "/me/posts/:id",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 300, timeWindow: "1 hour" } },
      schema: { params: idParams, body: postInputSchema, response: { 200: ownPostSchema } },
    },
    async (request) =>
      updatePost(deps, authOf(request), request.params.id, request.body, requestMeta(request)),
  );

  app.post(
    "/me/posts/:id/publish",
    {
      preHandler: requireAuth,
      schema: {
        params: idParams,
        body: publishPostRequestSchema,
        response: { 200: ownPostSchema },
      },
    },
    async (request) =>
      publishPost(
        deps,
        authOf(request),
        request.params.id,
        request.body.scheduledAt,
        requestMeta(request),
      ),
  );

  for (const [path, action] of [
    ["unschedule", unschedulePost],
    ["archive", archivePost],
    ["unarchive", unarchivePost],
  ] as const) {
    app.post(
      `/me/posts/:id/${path}`,
      { preHandler: requireAuth, schema: { params: idParams, response: { 200: ownPostSchema } } },
      async (request) => action(deps, authOf(request), request.params.id, requestMeta(request)),
    );
  }

  app.delete(
    "/me/posts/:id",
    {
      preHandler: requireAuth,
      schema: { params: idParams, response: { 200: messageResponseSchema } },
    },
    async (request) => {
      await deletePost(deps, authOf(request), request.params.id, requestMeta(request));
      return { message: "Post excluído." };
    },
  );

  // --- Leitura (visitante ou logado) -------------------------------------------------------
  // Sem preHandler: a sessão é opcional e só amplia o acesso (criador, assinante).

  app.get(
    "/creators/:handle/posts",
    {
      schema: {
        params: z.object({ handle: z.string().max(40) }),
        querystring: creatorPostsQuerySchema,
        response: { 200: creatorPostsResponseSchema },
      },
    },
    async (request, reply) => {
      const handle = handleSchema.safeParse(request.params.handle);
      if (!handle.success) throw new NotFoundError();
      // Resposta muda com a sessão e leva URLs assinadas: nunca em cache compartilhado.
      void reply.header("cache-control", "private, no-store");
      return listCreatorPosts(
        deps,
        request.auth?.userId ?? null,
        handle.data,
        request.query.before,
      );
    },
  );

  app.get(
    "/posts/:id",
    { schema: { params: idParams, response: { 200: publicPostSchema } } },
    async (request, reply) => {
      void reply.header("cache-control", "private, no-store");
      return getPublicPost(deps, request.auth?.userId ?? null, request.params.id);
    },
  );

  app.get(
    "/posts/:id/media/:mediaId/url",
    {
      schema: {
        params: z.object({ id: z.uuid(), mediaId: z.uuid() }),
        querystring: mediaUrlQuerySchema,
        response: { 200: mediaUrlResponseSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", "private, no-store");
      return postMediaUrl(
        deps,
        request.auth?.userId ?? null,
        request.params.id,
        request.params.mediaId,
        request.query.variant,
      );
    },
  );
};
