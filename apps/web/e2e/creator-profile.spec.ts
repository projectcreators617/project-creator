import { expect, test, type Page } from "@playwright/test";
import { makeCreator } from "./support/db";
import {
  createVerifiedAccount,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

/** PNG de 1×1 válido: o worker gera as variantes a partir dele. */
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** Entra e espera sair da tela de login (o redirecionamento grava a sessão). */
async function signIn(page: Page, email: string): Promise<void> {
  await loginViaUi(page, email);
  await page.waitForURL((url) => !url.pathname.startsWith("/entrar"));
}

function uniqueHandle(): string {
  return `e2e_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

test("criador completa o perfil e a página pública /@handle mostra só o que é público", async ({
  page,
  browser,
}) => {
  const errors = watchBrowserErrors(page);
  const handle = uniqueHandle();
  const email = await createVerifiedAccount(page, "perfil");
  await makeCreator(email, handle);
  await signIn(page, email);

  await page.goto("/criador");
  await expect(page.getByRole("heading", { name: "Painel do criador", level: 1 })).toBeVisible();
  await expect(page.getByText("0 de 2")).toBeVisible();
  await expect(page.getByText(`/@${handle}`)).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.getByRole("link", { name: "Editar perfil" }).click();
  await expect(page.getByRole("heading", { name: "Perfil", level: 1 })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  // Foto: envia, processa no worker e liga ao perfil.
  await page.locator("#profile-avatar").setInputFiles({
    name: "foto.png",
    mimeType: "image/png",
    buffer: TINY_PNG,
  });
  await expect(page.getByText("Imagem atualizada.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Remover foto" })).toBeVisible();

  // Categoria é obrigatória: o formulário avisa antes de enviar.
  await page.getByLabel("Nome no perfil").fill("Ana Aquarela");
  await page.getByRole("button", { name: "Salvar perfil" }).click();
  await expect(page.getByText("Escolha pelo menos uma categoria.")).toBeVisible();

  await page.getByLabel("Bio").fill("Aquarelas e tutoriais de pintura toda semana.");
  await page.getByLabel("Arte e ilustração").check();
  await page.getByRole("button", { name: "Adicionar link" }).click();
  await page.getByLabel("Nome do link 1").fill("Portfólio");
  await page.getByLabel("Endereço do link 1").fill("https://exemplo.com/aquarelas");
  await page.getByRole("button", { name: "Salvar perfil" }).click();
  await expect(page.getByText("Perfil salvo.")).toBeVisible();

  await page.goto("/criador");
  await expect(page.getByText("1 de 2")).toBeVisible();

  // Visitante sem sessão vê a página pública, renderizada no servidor.
  const visitor = await browser.newContext();
  const visitorPage = await visitor.newPage();
  const visitorErrors = watchBrowserErrors(visitorPage);
  const response = await visitorPage.goto(`/@${handle}`);
  expect(response?.status()).toBe(200);
  const main = visitorPage.locator("main");
  await expect(main.getByRole("heading", { name: "Ana Aquarela", level: 1 })).toBeVisible();
  await expect(main.getByText("Aquarelas e tutoriais de pintura toda semana.")).toBeVisible();
  await expect(main.getByText("Arte e ilustração")).toBeVisible();
  const link = main.getByRole("link", { name: /Portfólio/ });
  await expect(link).toHaveAttribute("rel", /noopener/);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(main.locator("img").first()).toHaveAttribute(
    "src",
    /^\/api\/v1\/storage\/public\/variants\//,
  );
  // Perfil em configuração: abre pelo link, mas fora dos buscadores.
  await expect(visitorPage.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(visitorPage.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    new RegExp(`/@${handle}$`),
  );
  expect(await visitorPage.content()).not.toContain(email);
  await expectNoSeriousA11yViolations(visitorPage);

  const missing = await visitorPage.goto("/@ninguem_aqui_xyz");
  expect(missing?.status()).toBe(404);
  expect(visitorErrors).toEqual([]);
  await visitor.close();
  expect(errors).toEqual([]);
});

test("painel do criador: quem não é criador vê o caminho da candidatura @mobile", async ({
  page,
}) => {
  const email = await createVerifiedAccount(page, "nao-criador");
  await signIn(page, email);
  await page.goto("/criador/perfil");
  const main = page.locator("main");
  await expect(main.getByText("Esta área é para criadores.", { exact: false })).toBeVisible();
  await expect(main.getByRole("link", { name: "Tornar-se criador" })).toHaveAttribute(
    "href",
    "/conta/criador",
  );
  await expectNoSeriousA11yViolations(page);
});
