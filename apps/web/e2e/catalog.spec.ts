import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations, watchBrowserErrors } from "./support/helpers";

/**
 * Catálogo do design system (Fase 1B): navegável no computador e no celular, sem
 * violações graves de acessibilidade nos dois modos, e operável só pelo teclado.
 */
test.describe("catálogo do design system", () => {
  test("abre sem erros e sem violações graves, no modo claro e no escuro @mobile", async ({
    page,
  }) => {
    const errors = watchBrowserErrors(page);
    await page.goto("/catalogo");
    await expect(
      page.getByRole("heading", { level: 1, name: "Catálogo do design system" }),
    ).toBeVisible();
    await expectNoSeriousA11yViolations(page);

    await page.getByRole("switch", { name: "Ver no modo escuro" }).check();
    await expect(page.locator('[data-theme="dark"]')).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    expect(errors).toEqual([]);
  });

  test("as fontes vêm do próprio site", async ({ page }) => {
    const fontHosts = new Set<string>();
    page.on("request", (request) => {
      if (request.resourceType() === "font") fontHosts.add(new URL(request.url()).host);
    });
    await page.goto("/catalogo");
    await page.evaluate(() => document.fonts.ready);
    const families = await page.evaluate(() =>
      [...document.fonts].filter((font) => font.status === "loaded").map((font) => font.family),
    );
    expect(families.some((family) => family.includes("Inter"))).toBe(true);
    expect(families.some((family) => family.includes("Manrope"))).toBe(true);
    expect([...fontHosts]).toEqual([new URL(page.url()).host]);
  });

  test("menu de ações: setas, Esc e foco de volta no botão", async ({ page }) => {
    await page.goto("/catalogo");
    const trigger = page.getByRole("button", { name: "Mais ações" });
    await trigger.focus();
    await page.keyboard.press("ArrowDown");
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Editar" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: "Duplicar" })).toBeFocused();
    // "Arquivar" está indisponível: as setas pulam o item.
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: "Excluir" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("abas: setas trocam de aba e de painel", async ({ page }) => {
    await page.goto("/catalogo");
    const posts = page.getByRole("tab", { name: "Posts" });
    await posts.focus();
    await page.keyboard.press("ArrowRight");
    const plans = page.getByRole("tab", { name: "Planos" });
    await expect(plans).toBeFocused();
    await expect(plans).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel", { name: "Planos" })).toBeVisible();
    await page.keyboard.press("End");
    await expect(page.getByRole("tab", { name: "Sobre" })).toBeFocused();
  });

  test("confirmação destrutiva: foco começa em Cancelar e o resultado é anunciado", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    const opener = page.getByRole("button", { name: "Excluir post" });
    await opener.click();
    const dialog = page.getByRole("alertdialog", { name: "Excluir este post?" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("não pode ser desfeita");
    await expect(dialog.getByRole("button", { name: "Cancelar" })).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();

    await opener.click();
    await dialog.getByRole("button", { name: "Excluir post" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Post excluído (exemplo)" }),
    ).toBeVisible();
    await expect(dialog).toBeHidden();
  });

  test("gaveta: abre como diálogo, fecha com Esc e devolve o foco @mobile", async ({ page }) => {
    await page.goto("/catalogo");
    const opener = page.getByRole("button", { name: "Abrir gaveta" });
    await opener.click();
    const drawer = page.getByRole("dialog", { name: "Menu" });
    await expect(drawer).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test("tabela: ordena pelo cabeçalho e pagina", async ({ page }) => {
    await page.goto("/catalogo");
    const table = page.getByRole("table", { name: "Assinantes (exemplo)" });
    const nameHeader = table.getByRole("columnheader", { name: "Nome" });
    await expect(nameHeader).toHaveAttribute("aria-sort", "none");
    await nameHeader.getByRole("button").click();
    await expect(nameHeader).toHaveAttribute("aria-sort", "ascending");
    await expect(table.getByRole("row").nth(1)).toContainText("Assinante Exemplo A");

    await page.getByRole("button", { name: "Página 2" }).click();
    await expect(page.getByRole("button", { name: "Página 2" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(table.getByRole("row").nth(1)).toContainText("Assinante Exemplo D");
  });

  test("envio de arquivos: recusa tipo errado e mostra progresso com cancelamento", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    const input = page.locator("#cat-upload");
    await input.setInputFiles({
      name: "notas.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("x"),
    });
    await expect(page.getByText('"notas.txt" não é de um tipo aceito.')).toBeVisible();

    await input.setInputFiles({
      name: "capa.png",
      mimeType: "image/png",
      buffer: Buffer.from("x"),
    });
    await expect(page.getByRole("progressbar", { name: "Enviando capa.png" })).toBeVisible();
    await page.getByRole("button", { name: "Cancelar envio de capa.png" }).click();
    await expect(page.getByText("Envio cancelado")).toBeVisible();
  });
});
