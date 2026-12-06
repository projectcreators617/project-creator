/**
 * Chave de idempotência nas criações da nossa API (§10.8). O cliente envia o cabeçalho
 * `Idempotency-Key` (gerado uma vez por tentativa de criação). Repetir a requisição com a
 * mesma chave devolve a resposta guardada, com `idempotent-replayed: true`, sem criar de
 * novo. A mesma chave com outro conteúdo é recusada. Só respostas de sucesso ficam
 * guardadas (24 h): depois de um erro, o cliente pode tentar de novo com a mesma chave.
 *
 * Uso na rota: `preHandler: [requireAuth, idem.preHandler]` e `onSend: idem.onSend`.
 */
import { createHash } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Prisma, PrismaClient } from "@pc/db";
import { isUniqueViolation } from "../modules/auth/auth.service.js";
import { ConflictError, UnauthorizedError, ValidationError } from "./errors.js";

export const IDEMPOTENCY_HEADER = "idempotency-key";
export const IDEMPOTENCY_REPLAY_HEADER = "idempotent-replayed";
const KEY_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;
const TTL_MS = 24 * 3_600_000;

export const IDEMPOTENCY_MESSAGES = {
  missing: "Envie o cabeçalho Idempotency-Key (8 a 100 letras, números, - ou _).",
  reused: "Esta chave de idempotência já foi usada com outro conteúdo.",
  inProgress: "A mesma requisição ainda está em andamento. Tente de novo em instantes.",
} as const;

export interface Idempotency {
  preHandler: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  onSend: (request: FastifyRequest, reply: FastifyReply, payload: unknown) => Promise<unknown>;
}

function hashBody(body: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(body ?? null))
    .digest("hex");
}

export function createIdempotency(prisma: PrismaClient): Idempotency {
  /** Registro criado por esta requisição (as repetidas não guardam nada). */
  const owned = new WeakMap<FastifyRequest, string>();

  async function claim(data: Prisma.IdempotencyKeyUncheckedCreateInput) {
    try {
      return { created: await prisma.idempotencyKey.create({ data }) };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return { created: null };
    }
  }

  return {
    async preHandler(request, reply) {
      if (!request.auth) throw new UnauthorizedError();
      const raw = request.headers[IDEMPOTENCY_HEADER];
      const key = Array.isArray(raw) ? raw[0] : raw;
      if (!key || !KEY_PATTERN.test(key)) {
        throw new ValidationError([
          { field: `headers.${IDEMPOTENCY_HEADER}`, message: IDEMPOTENCY_MESSAGES.missing },
        ]);
      }
      const where = {
        userId: request.auth.userId,
        scope: `${request.method} ${request.routeOptions.url ?? request.url}`,
        key,
      };
      const requestHash = hashBody(request.body);
      const data = { ...where, requestHash, expiresAt: new Date(Date.now() + TTL_MS) };

      let { created } = await claim(data);
      if (!created) {
        const existing = await prisma.idempotencyKey.findUnique({
          where: { userId_scope_key: where },
        });
        if (existing && existing.expiresAt < new Date()) {
          // Chave vencida: vale como nova.
          await prisma.idempotencyKey.deleteMany({ where: { id: existing.id } });
          ({ created } = await claim(data));
        } else if (existing) {
          if (existing.requestHash !== requestHash) {
            throw new ConflictError(IDEMPOTENCY_MESSAGES.reused);
          }
          if (existing.responseStatus === null) {
            throw new ConflictError(IDEMPOTENCY_MESSAGES.inProgress);
          }
          void reply.header(IDEMPOTENCY_REPLAY_HEADER, "true");
          return reply.code(existing.responseStatus).send(existing.responseBody);
        }
      }
      if (!created) throw new ConflictError(IDEMPOTENCY_MESSAGES.inProgress);
      owned.set(request, created.id);
      return undefined;
    },

    async onSend(request, reply, payload) {
      const id = owned.get(request);
      if (!id) return payload;
      owned.delete(request);
      if (reply.statusCode >= 200 && reply.statusCode < 300 && typeof payload === "string") {
        await prisma.idempotencyKey.update({
          where: { id },
          data: {
            responseStatus: reply.statusCode,
            responseBody: JSON.parse(payload) as Prisma.InputJsonValue,
          },
        });
      } else {
        // Erro: nada foi criado; a mesma chave pode ser usada na nova tentativa.
        await prisma.idempotencyKey.deleteMany({ where: { id } });
      }
      return payload;
    },
  };
}
