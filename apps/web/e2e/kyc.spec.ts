import { expect, test, type Page } from "@playwright/test";
import { makeCreator } from "./support/db";
import {
  createVerifiedAccount,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

async function signIn(page: Page, email: string): Promise<void> {
  await loginViaUi(page, email);
  await page.waitForURL((url) => !url.pathname.startsWith("/entrar"));
}

function uniqueHandle(): string {
  return `e2e_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

test("criador verifica a identidade no simulador: recusa, nova tentativa e aprovação", async ({
  page,
}) => {
  const errors = watchBrowserErrors(page);
  const email = await createVerifiedAccount(page, "kyc");
  await makeCreator(email, uniqueHandle());
  await signIn(page, email);

  await page.goto("/criador");
  const main = page.locator("main");
  await expect(main.getByText("Seu perfil está em configuração", { exact: false })).toBeVisible();
  await main.getByRole("link", { name: "Verificar identidade" }).click();

  await expect(
    page.getByRole("heading", { name: "Verificação de identidade", level: 1 }),
  ).toBeVisible();
  await expect(main.getByText("Não iniciada")).toBeVisible();
  await main.getByRole("button", { name: "Iniciar verificação" }).click();
  await expect(main.getByText("Em análise")).toBeVisible();
  await expect(main.getByText("nenhum documento é enviado", { exact: false })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await main.getByRole("button", { name: "Simular recusa" }).click();
  await expect(main.getByText("Não aprovada")).toBeVisible();
  await expect(main.getByText("Simulação de recusa", { exact: false })).toBeVisible();

  await main.getByRole("button", { name: "Verificar de novo" }).click();
  await main.getByRole("button", { name: "Simular aprovação" }).click();
  await expect(main.getByText("Verificada", { exact: true })).toBeVisible();
  await expect(main.getByRole("button", { name: "Simular aprovação" })).toHaveCount(0);

  // Verificada: o perfil sai de "em configuração" e a etapa aparece concluída.
  await page.goto("/criador");
  await expect(main.getByText("1 de 3")).toBeVisible();
  await expect(main.getByText("Seu perfil está em configuração", { exact: false })).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Verificar identidade" })).toHaveCount(0);
  expect(errors).toEqual([]);
});
