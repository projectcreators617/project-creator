import { z } from "zod";
import {
  dataExportDownloadSchema,
  dataExportFileSchema,
  dataExportListSchema,
} from "@pc/contracts";
import type { PrismaClient } from "@pc/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { StorageProvider } from "../../providers/storage/index.js";
import { UnauthorizedError } from "../../shared/errors.js";
import {
  clearSessionCookie,
  requestMeta,
  requireAuth,
  type AuthContext,
} from "../auth/auth.plugin.js";
import { deleteOwnAccount, type AccountDeletionDeps } from "./account-deletion.service.js";
import {
  dataExportDownloadUrl,
  listDataExports,
  requestDataExport,
} from "./data-export.service.js";

function authOf(request: { auth: AuthContext | null }): AuthContext {
  if (!request.auth) throw new UnauthorizedError();
  return request.auth;
}

const PRIVATE = "private, no-store";

/** Direitos do titular (PRODUCT_SPEC §14): cópia dos dados. */
export const privacyRoutes: FastifyPluginAsyncZod<{
  deps: { prisma: PrismaClient; storage: StorageProvider };
}> = async (app, { deps }) => {
  app.get(
    "/me/data-exports",
    { preHandler: requireAuth, schema: { response: { 200: dataExportListSchema } } },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      return listDataExports(deps.prisma, authOf(request).userId);
    },
  );

  app.post(
    "/me/data-exports",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 5, timeWindow: "1 hour" } },
      schema: { response: { 202: dataExportListSchema } },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      const list = await requestDataExport(
        deps.prisma,
        authOf(request).userId,
        requestMeta(request),
      );
      return reply.code(202).send(list);
    },
  );

  app.get(
    "/me/data-exports/:id/download",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 20, timeWindow: "1 hour" } },
      schema: {
        params: z.object({ id: z.uuid() }),
        querystring: z.object({ file: dataExportFileSchema }),
        response: { 200: dataExportDownloadSchema },
      },
    },
    async (request, reply) => {
      void reply.header("cache-control", PRIVATE);
      const url = await dataExportDownloadUrl(
        deps,
        authOf(request).userId,
        request.params.id,
        request.query.file,
        requestMeta(request),
      );
      return { url };
    },
  );
};

/** Exclusão da conta pelo titular (§14). Precisa do provedor para parar as renovações. */
export const accountDeletionRoutes: FastifyPluginAsyncZod<{
  deps: AccountDeletionDeps;
}> = async (app, { deps }) => {
  app.post(
    "/me/account/delete",
    {
      preHandler: requireAuth,
      config: { rateLimit: { max: 5, timeWindow: "1 hour" } },
      schema: {
        body: z.object({
          currentPassword: z.string().min(1).max(200),
          confirmation: z.string().max(20),
          code: z.string().max(40).optional(),
        }),
      },
    },
    async (request, reply) => {
      await deleteOwnAccount(deps, authOf(request).userId, request.body, requestMeta(request));
      // Só o id: depois de restaurar um backup, os logs dizem quem excluir de novo.
      request.log.info(
        { event: "privacy.account.deleted", userId: authOf(request).userId },
        "conta excluída",
      );
      clearSessionCookie(reply, deps.config);
      return reply.code(204).send();
    },
  );
};
