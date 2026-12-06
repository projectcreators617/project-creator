import { expect, test, type Page } from "@playwright/test";
import { approveKyc, createPlan, makeCreator, promoteToAdmin } from "./support/db";
import {
  createVerifiedAccount,
  enableTwoFactor,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

/** Criador à venda e um assinante com cartão de teste aprovado. Devolve o e-mail do assinante. */
async function paidCardSubscription(page: Page, label: string, planName: string) {
  const handle = `e2e_${label}${Date.now().toString(36)}`;
  const creatorEmail = await createVerifiedAccount(page, `${label}-criador`);
  await makeCreator(creatorEmail, handle);
  await approveKyc(handle);
  const plan = await createPlan(handle, planName, 2490);

  const fanEmail = await createVerifiedAccount(page, `${label}-fa`);
  await loginViaUi(page, fanEmail);
  await page.waitForURL((url) => !url.pathname.startsWith("/entrar"));
  await page.goto(`/assinar/${plan.id}`);
  await page.getByLabel("Cartão de crédito").check();
  await page.getByLabel("Cartão de teste aprovado").check();
  await page.getByRole("button", { name: /Assinar por R\$\s24,90\/mês/ }).click();
  await expect(page.getByText("Assinatura ativa")).toBeVisible();
  return { fanEmail, handle };
}

test("assinante pede o reembolso da primeira cobrança e a assinatura é encerrada", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchBrowserErrors(page);
  await paidCardSubscription(page, "rf", "Mensal");

  await expect(page.getByText(/Você pode pedir o reembolso integral até/)).toBeVisible();
  await page.getByRole("button", { name: "Pedir reembolso" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Pedir o reembolso?" });
  await expect(dialog.getByText(/Devolvemos R\$\s24,90/)).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  await dialog.getByRole("button", { name: "Sim, pedir reembolso" }).click();

  await expect(page.getByRole("status").getByText("Assinatura reembolsada")).toBeVisible();
  await expect(page.getByText("Reembolsada", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pedir reembolso" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancelar assinatura" })).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);
  expect(errors).toEqual([]);
});

test("super administrador reembolsa um pagamento com motivo e confere a conciliação", async ({
  page,
  browser,
}) => {
  test.setTimeout(150_000);
  const errors = watchBrowserErrors(page);

  // O assinante paga em outro contexto.
  const fanContext = await browser.newContext();
  const { fanEmail } = await paidCardSubscription(await fanContext.newPage(), "ra", "Anual");
  await fanContext.close();

  const adminEmail = await createVerifiedAccount(page, "financeiro-admin");
  await promoteToAdmin(adminEmail, "SUPER_ADMIN");
  await loginViaUi(page, adminEmail);
  await expect(page).toHaveURL(/\/conta$/);
  await enableTwoFactor(page, new Set());

  await page.goto("/admin/financeiro");
  await expect(page.getByRole("heading", { name: "Financeiro", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Divergências da conciliação" })).toBeVisible();

  await page.getByRole("button", { name: "Conferir agora" }).click();
  await expect(page.getByText(/Conferência feita:/)).toBeVisible();

  await page.getByLabel("Estado", { exact: true }).selectOption("CONFIRMED");
  const row = page.getByRole("row").filter({ hasText: fanEmail });
  await expect(row.getByText("Confirmado", { exact: true })).toBeVisible();
  await expect(row.getByText("Teste", { exact: true })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await row.getByRole("button", { name: "Reembolsar" }).click();
  const dialog = page.getByRole("dialog", { name: "Conceder reembolso" });
  await expect(dialog.getByText(/Devolver R\$\s24,90/)).toBeVisible();
  await dialog.getByLabel("Motivo").fill("curto");
  await dialog.getByRole("button", { name: "Reembolsar" }).click();
  await expect(dialog.getByText(/mínimo de 10 caracteres/)).toBeVisible();
  await dialog.getByLabel("Motivo").fill("Cobrança contestada pelo assinante por e-mail.");
  await dialog.getByRole("button", { name: "Reembolsar" }).click();

  await expect(page.getByText("Reembolso concluído.")).toBeVisible();
  await expect(row.getByText("Reembolsado", { exact: true })).toBeVisible();
  await expect(row.getByRole("button", { name: "Reembolsar" })).toHaveCount(0);
  expect(errors).toEqual([]);
});
