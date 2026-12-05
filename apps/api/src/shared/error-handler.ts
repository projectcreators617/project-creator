import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import {
  DomainError,
  ERROR_TITLES,
  PROBLEM_CONTENT_TYPE,
  problemType,
  RateLimitedError,
  type ErrorCode,
  type FieldError,
  type ProblemDetails,
} from "./errors.js";

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  405: "method_not_allowed",
  409: "conflict",
  413: "payload_too_large",
  415: "unsupported_media_type",
  429: "rate_limited",
};

function sendProblem(
  request: FastifyRequest,
  reply: FastifyReply,
  status: number,
  code: ErrorCode,
  extra: { detail?: string | undefined; errors?: FieldError[] | undefined } = {},
): FastifyReply {
  const problem: ProblemDetails = {
    type: problemType(code),
    title: ERROR_TITLES[code],
    status,
    instance: request.url.split("?")[0] ?? request.url,
    code,
    requestId: request.id,
  };
  if (extra.detail !== undefined) problem.detail = extra.detail;
  if (extra.errors !== undefined && extra.errors.length > 0) problem.errors = extra.errors;
  return reply.status(status).type(PROBLEM_CONTENT_TYPE).send(problem);
}

function toFieldPath(context: string | undefined, instancePath: string): string {
  const path = instancePath.replace(/^\//, "").replaceAll("/", ".");
  return [context, path].filter((part) => part !== undefined && part !== "").join(".");
}

/**
 * Handler central de erros: toda resposta de erro sai em RFC 9457, sem stack trace.
 */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | DomainError | Error, request, reply) => {
    if (error instanceof DomainError) {
      if (error instanceof RateLimitedError) {
        reply.header("Retry-After", String(error.retryAfterSeconds));
      }
      if (error.status >= 500) request.log.error({ err: error }, "domain error");
      return sendProblem(request, reply, error.status, error.code, {
        detail: error.detail,
        errors: error.fieldErrors,
      });
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      const errors = error.validation.map((issue) => ({
        field: toFieldPath(error.validationContext, issue.instancePath),
        message: issue.message ?? "Valor inválido.",
      }));
      return sendProblem(request, reply, 400, "validation_failed", { errors });
    }

    const status =
      "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;
    if (status >= 400 && status < 500) {
      // Erros do próprio Fastify (JSON malformado, corpo grande demais, content-type inválido...).
      return sendProblem(request, reply, status, CODE_BY_STATUS[status] ?? "bad_request");
    }

    // Erro inesperado: registrar com detalhes no log e responder de forma genérica.
    request.log.error({ err: error }, "unhandled error");
    return sendProblem(request, reply, 500, "internal_error");
  });

  app.setNotFoundHandler((request, reply) => sendProblem(request, reply, 404, "not_found"));
}
