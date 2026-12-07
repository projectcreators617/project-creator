import { expect, test } from "@playwright/test";
import {
  PASSWORD,
  createVerifiedAccount,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

test("titular pede a cópia dos dados, o job prepara e o arquivo baixa", async ({ page }) => {
  // O worker gera as cópias a cada minuto.
  test.setTimeout(150_000);
  const errors = watchBrowserErrors(page);
  const email = await createVerifiedAccount(page, "privacidade");
  await loginViaUi(page, email);
  await expect(page).toHaveURL(/\/conta$/);

  await page.goto("/conta/privacidade");
  await expect(page.getByRole("heading", { name: "Privacidade", level: 1 })).toBeVisible();
  await expect(page.getByText("Você ainda não pediu nenhuma cópia.")).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.getByRole("button", { name: "Pedir cópia dos dados" }).click();
  await expect(page.getByText("Pedido registrado.", { exact: false })).toBeVisible();
  await expect(page.getByText("Em preparo")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pedir cópia dos dados" })).toBeDisabled();

  await expect(async () => {
    await page.reload();
    await expect(page.getByText("Pronta", { exact: true })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 120_000, intervals: [5_000] });
  await expectNoSeriousA11yViolations(page);

  await page.getByRole("button", { name: "Baixar JSON completo" }).click();
  await expect(page).toHaveURL(/\/api\/v1\/storage\/local\//);
  await expect(page.locator("body")).toContainText(email);
  expect(errors).toEqual([]);
});

test("titular exclui a conta: sai da sessão e não entra mais", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = watchBrowserErrors(page);
  const email = await createVerifiedAccount(page, "exclusao");
  await loginViaUi(page, email);
  await expect(page).toHaveURL(/\/conta$/);

  await page.goto("/conta/privacidade");
  await expect(page.getByRole("heading", { name: "Excluir conta" })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.getByLabel("Senha atual").fill(PASSWORD);
  await page.getByLabel("Para confirmar, digite EXCLUIR").fill("talvez");
  await page.getByRole("button", { name: "Excluir minha conta" }).click();
  await expect(page.getByText("Digite EXCLUIR para confirmar.")).toBeVisible();

  await page.getByLabel("Para confirmar, digite EXCLUIR").fill("EXCLUIR");
  await page.getByRole("button", { name: "Excluir minha conta" }).click();
  // Sem sessão, o painel manda para a página inicial ou para o login.
  await expect(page).not.toHaveURL(/\/conta\/privacidade$/);

  await page.goto("/conta/privacidade");
  await expect(page).toHaveURL(/\/entrar/);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /incorret/i })).toBeVisible();
  expect(errors).toEqual([]);
});
