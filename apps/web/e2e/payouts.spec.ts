import { expect, test } from "@playwright/test";
import { approveKyc, makeCreator, promoteToAdmin } from "./support/db";
import {
  createVerifiedAccount,
  enableTwoFactor,
  expectNoSeriousA11yViolations,
  freshTotp,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

test("criador cadastra a chave Pix com o código do 2FA e vê o que falta para o repasse", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchBrowserErrors(page);
  const handle = `e2e_po${Date.now().toString(36)}`;
  const email = await createVerifiedAccount(page, "repasse-criador");
  await makeCreator(email, handle);
  await approveKyc(handle);
  await loginViaUi(page, email);
  await page.waitForURL((url) => !url.pathname.startsWith("/entrar"));
  const used = new Set<string>();
  const secret = await enableTwoFactor(page, used);

  await page.goto("/criador/financeiro");
  await expect(page.getByRole("heading", { name: "Financeiro", level: 1 })).toBeVisible();
  await expect(page.getByText("Disponível", { exact: true })).toBeVisible();
  await expect(page.getByText("Cadastre a chave Pix de recebimento.")).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.getByRole("button", { name: "Cadastrar chave Pix" }).click();
  const dialog = page.getByRole("dialog", { name: "Chave Pix de recebimento" });
  await dialog.getByLabel("Nome do titular").fill("Criadora E2E");
  await dialog.getByLabel("CPF do titular").fill("529.982.247-25");
  await dialog.getByLabel("Chave Pix").fill("111.444.777-35");
  await dialog.getByLabel("Código de verificação").fill(await freshTotp(secret, used));
  await dialog.getByRole("button", { name: "Salvar chave Pix" }).click();
  await expect(
    dialog.getByText("A chave CPF ou CNPJ precisa ser o documento do titular."),
  ).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await dialog.getByLabel("Chave Pix").fill("529.982.247-25");
  await dialog.getByRole("button", { name: "Salvar chave Pix" }).click();
  await expect(page.getByText("Chave Pix salva.")).toBeVisible();
  await expect(page.getByText("CPF · ***.982.247-**")).toBeVisible();
  await expect(page.getByText("Cadastre a chave Pix de recebimento.")).toHaveCount(0);
  await expect(
    page.getByText("O saldo disponível ainda não chegou ao mínimo para repasse."),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Extrato" })).toBeVisible();
  await expect(page.getByText("Nenhum pagamento recebido ainda.")).toBeVisible();

  // Visão geral: números do criador verificado, com gráfico acessível.
  await page.goto("/criador");
  await expect(page.getByRole("heading", { name: "Seus números" })).toBeVisible();
  await expect(page.getByText("Novos assinantes", { exact: true })).toBeVisible();
  await page.getByLabel("Período").selectOption("7");
  await expect(page.getByText("Receita bruta")).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  expect(errors).toEqual([]);
});

test("administração vê a fila de repasses no financeiro", async ({ page }) => {
  test.setTimeout(90_000);
  const errors = watchBrowserErrors(page);
  const adminEmail = await createVerifiedAccount(page, "repasse-admin");
  await promoteToAdmin(adminEmail, "SUPER_ADMIN");
  await loginViaUi(page, adminEmail);
  await expect(page).toHaveURL(/\/conta$/);
  await enableTwoFactor(page, new Set());
  await page.goto("/admin/financeiro");
  await expect(page.getByRole("heading", { name: "Repasses" })).toBeVisible();
  await expect(page.getByLabel("Situação do repasse")).toHaveValue("REQUESTED");
  await expectNoSeriousA11yViolations(page);
  expect(errors).toEqual([]);
});
