import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, errorMessage } from "./api";

describe("ApiError", () => {
  it("converte o campo da API (body.x) no nome do campo do formulário", () => {
    const error = new ApiError(
      {
        status: 400,
        code: "validation_failed",
        title: "Os dados enviados são inválidos.",
        errors: [
          { field: "body.birthDate", message: "É preciso ter 18 anos ou mais." },
          { field: "body.email", message: "Informe um e-mail válido." },
        ],
      },
      null,
    );
    expect(error.fieldErrors).toEqual({
      birthDate: "É preciso ter 18 anos ou mais.",
      email: "Informe um e-mail válido.",
    });
  });

  it("mostra o tempo de espera quando há bloqueio", () => {
    const blocked = (seconds: number) =>
      errorMessage(new ApiError({ status: 429, code: "rate_limited", title: "x" }, seconds));
    expect(blocked(1)).toBe("Muitas tentativas. Aguarde 1 segundo e tente novamente.");
    expect(blocked(90)).toBe("Muitas tentativas. Aguarde 2 minutos e tente novamente.");
  });

  it("nunca mostra detalhes de erros desconhecidos", () => {
    expect(errorMessage(new Error("stack interno"))).toBe(
      "Ocorreu um erro inesperado. Tente novamente em instantes.",
    );
  });
});

describe("api()", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("envia a chave de idempotência só quando pedida", async () => {
    const calls: Headers[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        calls.push(new Headers(init.headers));
        return new Response("{}", { status: 201, headers: { "content-type": "application/json" } });
      }),
    );
    await api("/me/plans", { body: { a: 1 }, idempotencyKey: "chave-de-teste-123" });
    await api("/me/plans");
    expect(calls[0]?.get("idempotency-key")).toBe("chave-de-teste-123");
    expect(calls[1]?.has("idempotency-key")).toBe(false);
  });
});
