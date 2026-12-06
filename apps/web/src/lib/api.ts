/**
 * Cliente da API para o navegador. Fala sempre com /api/v1 (mesma origem: o cookie de
 * sessão é de primeira parte). Erros chegam no formato RFC 9457 da API.
 */
import { MESSAGES } from "@/messages/pt-BR";

export interface ProblemDetails {
  status: number;
  code: string;
  title: string;
  detail?: string;
  errors?: { field: string; message: string }[];
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** Erros por campo, com o nome do campo do formulário ("body.email" vira "email"). */
  readonly fieldErrors: Record<string, string>;
  readonly retryAfterSeconds: number | null;

  constructor(problem: ProblemDetails, retryAfterSeconds: number | null) {
    super(problem.detail ?? problem.title);
    this.name = "ApiError";
    this.status = problem.status;
    this.code = problem.code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.fieldErrors = {};
    for (const error of problem.errors ?? []) {
      const field = error.field.replace(/^body\./, "");
      this.fieldErrors[field] ??= error.message;
    }
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /**
   * Chave de idempotência das criações (§10.8). Gere uma por tentativa de criação (não por
   * clique): repetir o envio com a mesma chave não cria duas vezes.
   */
  idempotencyKey?: string;
}

/**
 * Token CSRF da sessão atual, mantido pelo AuthProvider. Com sessão aberta, a API exige
 * o token em TODA requisição que altera estado (inclusive confirmar e-mail por link).
 */
let currentCsrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  currentCsrfToken = token;
}

function isProblem(value: unknown): value is ProblemDetails {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { status?: unknown }).status === "number" &&
    typeof (value as { code?: unknown }).code === "string" &&
    typeof (value as { title?: unknown }).title === "string"
  );
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (currentCsrfToken) headers["x-csrf-token"] = currentCsrfToken;
  if (options.idempotencyKey) headers["idempotency-key"] = options.idempotencyKey;

  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers,
      credentials: "same-origin",
      cache: "no-store",
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
  } catch {
    throw new ApiError(
      { status: 0, code: "network_error", title: MESSAGES.common.networkError },
      null,
    );
  }

  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json().catch(() => null);
  if (response.ok) return data as T;

  const retryAfter = Number(response.headers.get("retry-after"));
  throw new ApiError(
    isProblem(data)
      ? data
      : { status: response.status, code: "internal_error", title: MESSAGES.common.unexpected },
    Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
  );
}

/** Mensagem para mostrar a quem usa: inclui o tempo de espera quando houver bloqueio. */
export function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return MESSAGES.common.unexpected;
  if (error.code === "rate_limited" && error.retryAfterSeconds) {
    return MESSAGES.common.rateLimited(error.retryAfterSeconds);
  }
  return error.message;
}
