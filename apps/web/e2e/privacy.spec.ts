import { expect, test } from "@playwright/test";
import {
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
