import {
  acceptInviteRequestSchema,
  adminApplicationsQuerySchema,
  adminApplicationsResponseSchema,
  categoriesResponseSchema,
  createInviteRequestSchema,
  creatorApplicationRequestSchema,
  creatorApplicationSchema,
  creatorProfileCreatedResponseSchema,
  creatorStatusResponseSchema,
  messageResponseSchema,
  rejectApplicationRequestSchema,
} from "@pc/contracts";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { UnauthorizedError } from "../../shared/errors.js";
import { requestMeta, requireAdmin, requireAuth, type AuthContext } from "../auth/auth.plugin.js";
import {
  acceptInvite,
  applyAsCreator,
  approveApplication,
  createInvite,
  getCreatorStatus,
  listActiveCategories,
  listApplicationsForReview,
  rejectApplication,
  withdrawApplication,
  type CreatorDeps,
} from "./creators.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

const idParams = z.object({ id: z.uuid() });

export const creatorsRoutes: FastifyPluginAsyncZod<{ deps: CreatorDeps }> = async (
  app,
  { deps },
) => {
  const { prisma } = deps;

  app.get("/categories", { schema: { response: { 200: categoriesResponseSchema } } }, async () => {
    const categories = await listActiveCategories(prisma);
    return { categories: categories.map(({ slug, name }) => ({ slug, name })) };
  });

  // --- Quem quer virar criador --------------------------------------------------------

  app.get(
    "/me/creator",
    { preHandler: requireAuth, schema: { response: { 200: creatorStatusResponseSchema } } },
    async (request) => getCreatorStatus(prisma, authOf(request).userId),
  );

  app.post(
    "/me/creator/application",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        body: creatorApplicationRequestSchema,
        response: { 201: creatorApplicationSchema },
      },
    },
    async (request, reply) => {
      const application = await applyAsCreator(
        deps,
        authOf(request),
        request.body,
        requestMeta(request),
      );
      return reply.code(201).send(application);
    },
  );

  app.post(
    "/me/creator/application/withdraw",
    { preHandler: requireAuth, schema: { response: { 200: messageResponseSchema } } },
    async (request) => {
      await withdrawApplication(deps, authOf(request), requestMeta(request));
      return { message: "Candidatura retirada." };
    },
  );

  app.post(
    "/me/creator/invite/accept",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 10, timeWindow: "1 hour" } },
      schema: {
        body: acceptInviteRequestSchema,
        response: { 201: creatorProfileCreatedResponseSchema },
      },
    },
    async (request, reply) => {
      const result = await acceptInvite(deps, authOf(request), request.body, requestMeta(request));
      return reply.code(201).send(result);
    },
  );

  // --- Administração (§4.4: papel administrativo + 2FA) ------------------------------------

  app.get(
    "/admin/creator-applications",
    {
      preHandler: requireAdmin,
      schema: {
        querystring: adminApplicationsQuerySchema,
        response: { 200: adminApplicationsResponseSchema },
      },
    },
    async (request) => ({
      applications: await listApplicationsForReview(prisma, request.query.status),
    }),
  );

  app.post(
    "/admin/creator-applications/:id/approve",
    {
      preHandler: requireAdmin,
      schema: { params: idParams, response: { 200: creatorProfileCreatedResponseSchema } },
    },
    async (request) =>
      approveApplication(deps, authOf(request), request.params.id, requestMeta(request)),
  );

  app.post(
    "/admin/creator-applications/:id/reject",
    {
      preHandler: requireAdmin,
      schema: {
        params: idParams,
        body: rejectApplicationRequestSchema,
        response: { 200: messageResponseSchema },
      },
    },
    async (request) => {
      await rejectApplication(
        deps,
        authOf(request),
        request.params.id,
        request.body.reason,
        requestMeta(request),
      );
      return { message: "Candidatura recusada. O candidato foi avisado por e-mail." };
    },
  );

  app.post(
    "/admin/creator-invites",
    {
      preHandler: requireAdmin,
      config: { rateLimit: { max: 30, timeWindow: "1 hour" } },
      schema: { body: createInviteRequestSchema, response: { 202: messageResponseSchema } },
    },
    async (request, reply) => {
      await createInvite(deps, authOf(request), request.body.email, requestMeta(request));
      return reply.code(202).send({ message: "Convite enviado." });
    },
  );
};
