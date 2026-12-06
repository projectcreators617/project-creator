import { describe, expect, it } from "vitest";
import { discoveryApiPath, discoveryHref, parseDiscoveryParams } from "./discovery";

describe("parâmetros da descoberta", () => {
  it("converte para a API e ignora valores inválidos", () => {
    const params = parseDiscoveryParams({
      q: "  violão ",
      categoria: "musica",
      ordem: "novos",
      pagina: "2",
    });
    expect(params).toEqual({ q: "violão", category: "musica", sort: "newest", page: 2 });
    expect(discoveryApiPath(params)).toBe(
      "/creators?q=viol%C3%A3o&category=musica&sort=newest&page=2",
    );

    expect(
      parseDiscoveryParams({ q: ["a", "b"], categoria: "X!", ordem: "assinantes", pagina: "99" }),
    ).toEqual({ q: "a", category: null, sort: null, page: 1 });
    expect(parseDiscoveryParams({ q: "x".repeat(150) }).q).toHaveLength(100);
    expect(discoveryApiPath(parseDiscoveryParams({}))).toBe("/creators");
  });

  it("monta os links de página sem repetir a categoria da própria página", () => {
    const params = parseDiscoveryParams({ q: "arte", categoria: "musica", ordem: "relevancia" });
    expect(discoveryHref("/explorar", params, 3)).toBe(
      "/explorar?q=arte&categoria=musica&ordem=relevancia&pagina=3",
    );
    expect(discoveryHref("/categorias/musica", { ...params, q: "", sort: null }, 1)).toBe(
      "/categorias/musica",
    );
  });
});
