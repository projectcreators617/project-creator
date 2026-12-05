import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast";

const css = readFileSync(fileURLToPath(new URL("../app/globals.css", import.meta.url)), "utf8");

/** Lê as variáveis --pc-* de um bloco do CSS (":root" ou '[data-theme="dark"]'). */
function readTokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Bloco ${selector} não encontrado em globals.css`);
  const block = css.slice(start, css.indexOf("\n}", start));
  const tokens: Record<string, string> = {};
  for (const [, name, value] of block.matchAll(/--pc-([a-z0-9-]+):\s*(#[0-9a-f]{6});/gi)) {
    if (name && value) tokens[name] = value.toLowerCase();
  }
  return tokens;
}

const TEXT = 4.5; // WCAG 1.4.3: texto normal
const UI = 3; // WCAG 1.4.11: bordas de campos e indicador de foco

/** Pares usados juntos na interface: [frente, fundo, mínimo]. */
const PAIRS: ReadonlyArray<readonly [string, string, number]> = [
  ...["bg", "surface", "surface-muted"].flatMap((bg) => [
    ["text", bg, TEXT] as const,
    ["text-muted", bg, TEXT] as const,
    ["text-subtle", bg, TEXT] as const,
    ["brand", bg, TEXT] as const,
    ["border-strong", bg, UI] as const,
    ["focus", bg, UI] as const,
    ["chart-1", bg, UI] as const,
  ]),
  ["on-brand", "brand", TEXT],
  ["on-brand", "brand-hover", TEXT],
  ["text", "brand-soft", TEXT],
  ["surface", "error", TEXT],
  ["surface", "error-hover", TEXT],
  ["text", "surface-sunken", TEXT],
  ...(["exclusive", "success", "warning", "error", "info"] as const).flatMap((tone) => [
    [tone, "surface", TEXT] as const,
    [tone, `${tone}-soft`, TEXT] as const,
    ["text", `${tone}-soft`, TEXT] as const,
  ]),
];

describe.each([
  ["claro", ":root"],
  ["escuro", '[data-theme="dark"]'],
])("tokens do modo %s", (_mode, selector) => {
  const tokens = readTokens(selector);

  it.each(PAIRS)("%s sobre %s tem contraste de pelo menos %s:1", (fg, bg, minimum) => {
    const foreground = tokens[fg];
    const background = tokens[bg];
    expect(foreground, `--pc-${fg} ausente`).toBeDefined();
    expect(background, `--pc-${bg} ausente`).toBeDefined();
    expect(contrastRatio(foreground ?? "", background ?? "")).toBeGreaterThanOrEqual(minimum);
  });
});

describe("contrastRatio", () => {
  it("calcula os extremos e um valor de referência", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });

  it("recusa cores fora do formato #rrggbb", () => {
    expect(() => contrastRatio("red", "#ffffff")).toThrow(/Cor inválida/);
  });
});
