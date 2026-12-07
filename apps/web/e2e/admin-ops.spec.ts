import { expect, test } from "@playwright/test";
import { promoteToAdmin } from "./support/db";
import {
  createVerifiedAccount,
  enableTwoFactor,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

test("administração consulta assinaturas e jobs com falha", async ({ page }) => {
  test.setTimeout(60_000);
  const errors = watchBrowserErrors(page);
  const email = await createVerifiedAccount(page, "operacao");
  await promoteToAdmin(email, "SUPER_ADMIN");
  await loginViaUi(page, email);
  await expect(page).toHaveURL(/\/conta$/);
  await enableTwoFactor(page, new Set());

  await page.goto("/admin/assinaturas");
  await expect(page.getByRole("heading", { name: "Assinaturas", level: 1 })).toBeVisible();
  await page.getByLabel("Situação").selectOption("ACTIVE");
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(
    page
      .getByRole("table", { name: "Assinaturas encontradas" })
      .or(page.getByText("Nenhuma assinatura encontrada.")),
  ).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.goto("/admin/jobs");
  await expect(page.getByRole("heading", { name: "Jobs com falha", level: 1 })).toBeVisible();
  await expect(
    page.getByRole("table", { name: "Jobs com falha" }).or(page.getByText("Nenhum job com falha.")),
  ).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  expect(errors).toEqual([]);
});
