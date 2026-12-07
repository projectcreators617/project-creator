import { expect, test } from "@playwright/test";
import { promoteToAdmin } from "./support/db";
import {
  createVerifiedAccount,
  enableTwoFactor,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

test("moderação busca uma conta, suspende com motivo e reativa", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const errors = watchBrowserErrors(page);

  const targetContext = await browser.newContext();
  const targetEmail = await createVerifiedAccount(await targetContext.newPage(), "usuarios-alvo");
  await targetContext.close();

  const moderatorEmail = await createVerifiedAccount(page, "usuarios-moderador");
  await promoteToAdmin(moderatorEmail);
  await loginViaUi(page, moderatorEmail);
  await expect(page).toHaveURL(/\/conta$/);
  await enableTwoFactor(page, new Set());

  await page.goto("/admin/usuarios");
  await expect(page.getByRole("heading", { name: "Usuários e criadores", level: 1 })).toBeVisible();
  await page.getByLabel("Buscar", { exact: true }).fill(targetEmail);
  await page.getByRole("button", { name: "Buscar" }).click();
  const table = page.getByRole("table", { name: "Contas encontradas" });
  await expect(table.getByText(targetEmail)).toBeVisible();
  await expect(table.getByRole("button", { name: /Ver detalhes/ })).toHaveCount(1);
  await table.getByRole("button", { name: /Ver detalhes/ }).click();

  const detail = page.getByRole("region", { name: /Conta de/ });
  await expect(detail.getByText("Nenhuma mudança de situação.")).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await detail.getByLabel("Nova situação").selectOption("SUSPENDED");
  await detail.getByLabel("Motivo").fill("Golpe relatado por assinantes");
  await detail.getByRole("button", { name: "Aplicar" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Aplicar" }).click();
  await expect(page.getByText("Situação atualizada.")).toBeVisible();
  await expect(detail.getByText(/Ativa → Suspensa/)).toBeVisible();

  await detail.getByLabel("Nova situação").selectOption("ACTIVE");
  await detail.getByLabel("Motivo").fill("Engano confirmado pela moderação");
  await detail.getByRole("button", { name: "Aplicar" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Aplicar" }).click();
  await expect(detail.getByText(/Suspensa → Ativa/)).toBeVisible();
  expect(errors).toEqual([]);
});
