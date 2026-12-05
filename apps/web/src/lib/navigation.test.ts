import { describe, expect, it } from "vitest";
import { loginUrl, safeNextPath } from "./navigation";

describe("safeNextPath", () => {
  it("aceita caminhos do próprio site", () => {
    expect(safeNextPath("/conta/criador")).toBe("/conta/criador");
    expect(safeNextPath("/convite-criador?x=1")).toBe("/convite-criador?x=1");
  });

  it("recusa destinos externos ou estranhos e usa o padrão", () => {
    for (const bad of [
      null,
      "",
      "https://golpe.example",
      "//golpe.example",
      "/\\golpe.example",
      "javascript:alert(1)",
      "conta",
      "/conta\n",
      `/${"a".repeat(400)}`,
    ]) {
      expect(safeNextPath(bad)).toBe("/conta");
    }
  });

  it("monta o link de login com o destino codificado", () => {
    expect(loginUrl("/convite-criador")).toBe("/entrar?next=%2Fconvite-criador");
  });
});
