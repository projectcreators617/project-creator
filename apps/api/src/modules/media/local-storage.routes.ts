/**
 * Rotas do armazenamento LOCAL (só desenvolvimento e testes; D63). Fazem o papel do R2:
 * - PUT  /storage/local/<token>: recebe o arquivo (token de envio: chave, tipo e tamanho);
 * - GET  /storage/local/<token>: entrega arquivo privado (token de leitura, curto);
 * - GET  /storage/public/<chave>: entrega arquivo do bucket público.
 * O token é a autorização (como uma URL pré-assinada): sem cookie, sem CSRF.
 */
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import {
  contentTypeOf,
  isSafeKey,
  verifyStorageToken,
  type LocalStorageProvider,
} from "../../providers/storage/index.js";
import { DomainError, ForbiddenError, NotFoundError } from "../../shared/errors.js";

class PayloadTooLargeError extends DomainError {
  constructor() {
    super(413, "payload_too_large");
  }
}

/** Interrompe o envio assim que passar do tamanho permitido. */
function limitBytes(max: number): Transform {
  let total = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      total += chunk.length;
      if (total > max) callback(new PayloadTooLargeError());
      else callback(null, chunk);
    },
  });
}

/** Responde com o arquivo, com suporte a um intervalo de bytes (avançar o vídeo). */
async function sendFile(
  reply: FastifyReply,
  path: string,
  key: string,
  range: string | undefined,
  cacheControl: string,
) {
  let size: number;
  try {
    const info = await stat(path);
    if (!info.isFile()) throw new NotFoundError();
    size = info.size;
  } catch {
    throw new NotFoundError();
  }
  reply
    .header("content-type", contentTypeOf(key))
    .header("cache-control", cacheControl)
    .header("accept-ranges", "bytes")
    .header("x-content-type-options", "nosniff");
  const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;
  if (match && size > 0) {
    const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2] || 0));
    const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      return reply.code(416).header("content-range", `bytes */${size}`).send();
    }
    reply
      .code(206)
      .header("content-range", `bytes ${start}-${end}/${size}`)
      .header("content-length", String(end - start + 1));
    return reply.send(createReadStream(path, { start, end }));
  }
  reply.header("content-length", String(size));
  return reply.send(createReadStream(path));
}

export const localStorageRoutes: FastifyPluginAsync<{
  storage: LocalStorageProvider;
  signingKey: Buffer;
}> = async (app, { storage, signingKey }) => {
  // O corpo do PUT é o arquivo bruto: entregue como fluxo, gravado direto no disco.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", (_request, payload, done) => done(null, payload));

  app.put<{ Params: { token: string } }>(
    "/storage/local/:token",
    { config: { csrf: false, rateLimit: { max: 300, timeWindow: "1 hour" } } },
    async (request, reply) => {
      const token = verifyStorageToken(request.params.token, signingKey);
      if (!token || token.op !== "put" || !token.max) throw new ForbiddenError();
      if (request.headers["content-type"] !== token.ct) throw new ForbiddenError();
      const declared = Number(request.headers["content-length"] ?? Number.NaN);
      if (Number.isFinite(declared) && declared > token.max) throw new PayloadTooLargeError();

      const target = storage.path(token.b, token.k);
      await mkdir(dirname(target), { recursive: true });
      const temporary = `${target}.${request.id}.upload`;
      try {
        await pipeline(
          request.body as Readable,
          limitBytes(token.max),
          createWriteStream(temporary),
        );
        await rename(temporary, target);
      } catch (error) {
        await rm(temporary, { force: true });
        throw error;
      }
      return reply.code(200).send({ ok: true });
    },
  );

  app.get<{ Params: { token: string } }>("/storage/local/:token", async (request, reply) => {
    const token = verifyStorageToken(request.params.token, signingKey);
    if (!token || token.op !== "get") throw new ForbiddenError();
    const remaining = Math.max(0, token.exp - Math.floor(Date.now() / 1000));
    // Mídia privada: nunca em cache público (§7.3).
    return sendFile(
      reply,
      storage.path(token.b, token.k),
      token.k,
      request.headers.range,
      `private, max-age=${remaining}`,
    );
  });

  app.get<{ Params: { "*": string } }>("/storage/public/*", async (request, reply) => {
    const key = request.params["*"];
    if (!isSafeKey(key) || !key.startsWith("variants/")) throw new NotFoundError();
    // Chaves únicas por arquivo: podem ficar em cache por muito tempo.
    return sendFile(
      reply,
      storage.path("PUBLIC", key),
      key,
      request.headers.range,
      "public, max-age=31536000, immutable",
    );
  });
};
