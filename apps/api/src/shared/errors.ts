/**
 * Erros de domínio e formato de resposta RFC 9457 (Problem Details) — PRODUCT_SPEC §3.3.
 * `code` é estável (contrato com o frontend); `title` é a mensagem em pt-BR para o usuário.
 */

export const PROBLEM_CONTENT_TYPE = "application/problem+json; charset=utf-8";

export interface FieldError {
  /** Caminho do campo, ex.: "body.email". */
  field: string;
  message: string;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  code: string;
  requestId: string;
  errors?: FieldError[];
}

/** Títulos padrão por código. Textos de usuário centralizados aqui. */
export const ERROR_TITLES = {
  validation_failed: "Os dados enviados são inválidos.",
  not_found: "Recurso não encontrado.",
  method_not_allowed: "Método não permitido.",
  unauthorized: "É preciso entrar na sua conta.",
  forbidden: "Você não tem permissão para esta ação.",
  conflict: "A operação conflita com o estado atual.",
  rate_limited: "Muitas tentativas. Aguarde um pouco e tente novamente.",
  payload_too_large: "O conteúdo enviado é grande demais.",
  unsupported_media_type: "Formato de conteúdo não suportado.",
  bad_request: "Requisição inválida.",
  invalid_credentials: "E-mail ou senha incorretos.",
  invalid_token: "Este link é inválido ou expirou. Peça um novo.",
  account_unavailable: "Esta conta está indisponível. Fale com o suporte.",
  two_factor_invalid: "Código de verificação inválido. Confira o aplicativo e tente de novo.",
  two_factor_required: "Ative a verificação em duas etapas para acessar esta área.",
  two_factor_mandatory: "A verificação em duas etapas é obrigatória para o seu tipo de conta.",
  email_not_verified: "Confirme seu e-mail antes de continuar.",
  content_policy_required: "Aceite a Política de Conteúdo antes de publicar.",
  kyc_required: "Conclua a verificação de identidade para publicar conteúdo exclusivo.",
  content_locked: "Este conteúdo é exclusivo para assinantes.",
  subscription_self: "Você não pode assinar o seu próprio perfil.",
  subscription_exists: "Você já tem uma assinatura com este criador.",
  plan_unavailable: "Este plano não está disponível para novas assinaturas.",
  csrf_failed:
    "Não foi possível confirmar a origem da requisição. Recarregue a página e tente de novo.",
  internal_error: "Ocorreu um erro inesperado. Tente novamente em instantes.",
} as const;

export type ErrorCode = keyof typeof ERROR_TITLES;

export function problemType(code: string): string {
  return `urn:problem:${code}`;
}

export class DomainError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly detail: string | undefined;
  readonly fieldErrors: FieldError[] | undefined;

  constructor(
    status: number,
    code: ErrorCode,
    options: { detail?: string; fieldErrors?: FieldError[]; cause?: unknown } = {},
  ) {
    super(ERROR_TITLES[code], { cause: options.cause });
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.detail = options.detail;
    this.fieldErrors = options.fieldErrors;
  }
}

export class ValidationError extends DomainError {
  constructor(fieldErrors: FieldError[]) {
    super(400, "validation_failed", { fieldErrors });
  }
}

export class NotFoundError extends DomainError {
  constructor(detail?: string) {
    super(404, "not_found", detail === undefined ? {} : { detail });
  }
}

export class UnauthorizedError extends DomainError {
  constructor() {
    super(401, "unauthorized");
  }
}

export class ForbiddenError extends DomainError {
  constructor(
    code:
      | "forbidden"
      | "csrf_failed"
      | "account_unavailable"
      | "two_factor_required"
      | "two_factor_mandatory"
      | "email_not_verified"
      | "content_policy_required"
      | "kyc_required"
      | "content_locked" = "forbidden",
  ) {
    super(403, code);
  }
}

export class InvalidCredentialsError extends DomainError {
  constructor() {
    super(401, "invalid_credentials");
  }
}

export class InvalidTwoFactorCodeError extends DomainError {
  constructor() {
    super(401, "two_factor_invalid");
  }
}

export class InvalidTokenError extends DomainError {
  constructor() {
    super(400, "invalid_token");
  }
}

export class ConflictError extends DomainError {
  constructor(detail?: string) {
    super(409, "conflict", detail === undefined ? {} : { detail });
  }
}

export class RateLimitedError extends DomainError {
  /** Usado pelo Fastify para definir o status da resposta. */
  readonly statusCode = 429;
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super(429, "rate_limited", {
      detail: `Tente novamente em ${retryAfterSeconds} segundo(s).`,
    });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
