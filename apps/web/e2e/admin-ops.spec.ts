import { expect, test } from "@playwright/test";
import { promoteToAdmin } from "./support/db";
import {
  createVerifiedAccount,
  enableTwoFactor,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

test("administração consulta assinaturas, jobs com falha, métricas e auditoria", async ({
  page,
}) => {
  test.setTimeout(90_000);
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

  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Visão geral", level: 1 })).toBeVisible();
  await expect(page.getByText("Assinantes com acesso")).toBeVisible();
  await page.getByLabel("Incluir dados de teste").check();
  await page.getByRole("button", { name: "Atualizar" }).click();
  await expect(page.getByText("Inclui dados de teste", { exact: false })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.goto("/admin/auditoria");
  await expect(page.getByRole("heading", { name: "Auditoria", level: 1 })).toBeVisible();
  await page.getByLabel("Ação (começo do nome)").fill("auth.");
  await page.getByRole("button", { name: "Filtrar" }).click();
  await expect(page.getByRole("table", { name: "Registros de auditoria" })).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  expect(errors).toEqual([]);
});
