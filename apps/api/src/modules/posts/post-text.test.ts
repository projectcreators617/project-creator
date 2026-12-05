import { describe, expect, it } from "vitest";
import { renderPostBody } from "./post-text.js";

describe("texto do post", () => {
  it("parágrafos, quebras, listas, negrito e itálico", () => {
    expect(renderPostBody("Olá **mundo**\nlinha _dois_\n\n- um\n- dois")).toBe(
      "<p>Olá <strong>mundo</strong><br />linha <em>dois</em></p><ul><li>um</li><li>dois</li></ul>",
    );
  });

  it("escapa HTML: nada de script, atributos ou tags vindas do criador", () => {
    const html = renderPostBody('<script>alert(1)</script><img src=x onerror="alert(1)">');
    // Nenhuma tag de verdade além das permitidas, e nenhum atributo de evento.
    expect(html).not.toMatch(/<(script|img)/i);
    expect(html).not.toMatch(/<[a-z]+[^>]*\son\w+=/i);
    expect(html).toContain("&lt;script&gt;");
  });

  it("só links https, sempre com rel e target fixos", () => {
    const html = renderPostBody("veja https://exemplo.com/a?b=1. e javascript:alert(1)");
    expect(html).toContain(
      '<a href="https://exemplo.com/a?b=1" rel="nofollow ugc noopener noreferrer" target="_blank">',
    );
    expect(html).not.toContain('href="javascript');
  });

  it("aspas no endereço não quebram o atributo", () => {
    const html = renderPostBody('https://exemplo.com/"onmouseover="alert(1)');
    expect(html).toContain('<a href="https://exemplo.com/"');
    expect(html).not.toMatch(/<[a-z]+[^>]*\son\w+=/i);
  });

  it("texto vazio vira HTML vazio", () => {
    expect(renderPostBody("  \n\n ")).toBe("");
  });
});
