import { describe, expect, it } from "vitest";
import { ApiError, errorMessage } from "./api";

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
