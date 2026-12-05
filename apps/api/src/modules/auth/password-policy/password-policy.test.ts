import { describe, expect, it } from "vitest";
import { checkPassword } from "./password-policy.js";

describe("checkPassword", () => {
  it("aceita senha forte", () => {
    expect(checkPassword("correto cavalo bateria grampo")).toBeNull();
    expect(checkPassword("Xk9#pLm2vQ")).toBeNull();
  });

  it("recusa tamanho fora do limite", () => {
    expect(checkPassword("curta1!")).toBe("tooShort");
    expect(checkPassword("a1".repeat(65))).toBe("tooLong");
  });

  it("recusa senha da lista comum, sem diferenciar maiúsculas", () => {
    expect(checkPassword("1234567890")).toBe("common");
    expect(checkPassword("QWERTYUIOP")).toBe("common");
  });

  it("recusa palavra comum com números ou símbolos no fim ou no início", () => {
    expect(checkPassword("password123456")).toBe("common");
    expect(checkPassword("Flamengo2024!")).toBe("common");
    expect(checkPassword("senha1234567")).toBe("common");
    expect(checkPassword("2024brasil!!")).toBe("common");
  });

  it("recusa senha repetitiva", () => {
    expect(checkPassword("aaaaaaaaaaaa")).toBe("tooRepetitive");
    expect(checkPassword("abababababab")).toBe("tooRepetitive");
  });

  it("recusa senha que contém o e-mail ou o nome", () => {
    expect(checkPassword("xmarianasilva9", { email: "marianasilva@exemplo.com" })).toBe(
      "containsPersonalData",
    );
    expect(checkPassword("Oliveira#2026x", { displayName: "Ana Oliveira" })).toBe(
      "containsPersonalData",
    );
  });
});
