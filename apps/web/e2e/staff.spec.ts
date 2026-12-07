import { expect, test } from "@playwright/test";
import { promoteToAdmin } from "./support/db";
import {
  createVerifiedAccount,
  enableTwoFactor,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

test("super administrador coloca uma conta na equipe com papel e motivo", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const errors = watchBrowserErrors(page);

  const memberContext = await browser.newContext();
  const memberEmail = await createVerifiedAccount(await memberContext.newPage(), "equipe-membro");
  await memberContext.close();

  const adminEmail = await createVerifiedAccount(page, "equipe-super");
  await promoteToAdmin(adminEmail, "SUPER_ADMIN");
  await loginViaUi(page, adminEmail);
  await expect(page).toHaveURL(/\/conta$/);
  await enableTwoFactor(page, new Set());

  await page.goto("/admin/equipe");
  await expect(page.getByRole("heading", { name: "Equipe", level: 1 })).toBeVisible();
  await expect(page.getByRole("table", { name: "Pessoas da equipe" })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.getByLabel("E-mail da conta").fill(memberEmail);
  await page.getByLabel("Financeiro (reembolsos, divergências e repasses)").check();
  await page.getByLabel("Motivo").fill("Entrou na equipe financeira");
  await page.getByRole("button", { name: "Salvar papéis" }).click();
  await expect(page.getByText("Papéis atualizados.")).toBeVisible();

  const row = page.getByRole("row", { name: new RegExp(memberEmail) });
  await expect(row.getByText("Financeiro (reembolsos, divergências e repasses)")).toBeVisible();
  expect(errors).toEqual([]);
});

test("administrador sem papel de super administrador não altera a equipe", async ({ page }) => {
  test.setTimeout(60_000);
  const email = await createVerifiedAccount(page, "equipe-moderador");
  await promoteToAdmin(email);
  await loginViaUi(page, email);
  await expect(page).toHaveURL(/\/conta$/);
  await enableTwoFactor(page, new Set());

  await page.goto("/admin/equipe");
  await expect(
    page.getByText("Só super administradores consultam e alteram a equipe."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Salvar papéis" })).toHaveCount(0);
});
