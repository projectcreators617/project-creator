import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { FastifyRequest, FastifyServerOptions } from "fastify";
import type { Config } from "../config/env.js";

export const REQUEST_ID_HEADER = "x-request-id";

/** Aceita o requestId recebido (ex.: vindo do frontend) só se tiver formato seguro. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

export function generateRequestId(request: IncomingMessage): string {
  const incoming = request.headers[REQUEST_ID_HEADER];
  if (typeof incoming === "string" && SAFE_REQUEST_ID.test(incoming)) return incoming;
  return randomUUID();
}

/**
 * Campos removidos dos logs (PRODUCT_SPEC §13: logs sem dados pessoais nem segredos).
 * Corpos de requisição não são registrados pelo Fastify por padrão; estes caminhos cobrem
 * objetos que o código registrar explicitamente.
 */
export const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-csrf-token"]',
  'req.headers["x-site-auth"]',
  'res.headers["set-cookie"]',
  "*.password",
  "*.newPassword",
  "*.currentPassword",
  "*.token",
  "*.secret",
  "*.email",
  "*.cpf",
  "*.cnpj",
  "*.totp",
  "*.recoveryCode",
];

/**
 * URL registrada nos logs: sem a query string (buscas do painel podem trazer e-mail ou nome)
 * e sem o token das URLs assinadas do armazenamento local.
 */
export function safeLogUrl(url: string): string {
  const path = url.split("?")[0] ?? "";
  return path.replace(/(\/storage\/local\/)[^/]+/, "$1[removido]");
}

export function loggerOptions(config: Config): Exclude<FastifyServerOptions["logger"], undefined> {
  const usePretty = config.APP_ENV === "local" && process.stdout.isTTY;
  return {
    level: config.LOG_LEVEL,
    redact: { paths: REDACT_PATHS, censor: "[removido]" },
    serializers: {
      req: (request: FastifyRequest) => ({
        method: request.method,
        url: safeLogUrl(request.url),
        host: request.host,
        remoteAddress: request.ip,
      }),
    },
    ...(usePretty
      ? { transport: { target: "pino-pretty", options: { translateTime: "SYS:HH:MM:ss" } } }
      : {}),
  };
}
