import { expect, test } from "@playwright/test";
import { approveKyc, createPlan, createPlanPost, makeCreator } from "./support/db";
import {
  createVerifiedAccount,
  expectNoSeriousA11yViolations,
  loginViaUi,
  logoutViaUi,
  watchBrowserErrors,
} from "./support/helpers";

test("assinante paga com Pix no simulador e o post do plano é liberado só depois da confirmação", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchBrowserErrors(page);
  const handle = `e2e_ck${Date.now().toString(36)}`;
  const creatorEmail = await createVerifiedAccount(page, "checkout-criador");
  await makeCreator(creatorEmail, handle);
  await approveKyc(handle);
  const plan = await createPlan(handle, "Bastidores", 1490);
  await createPlanPost(handle, plan.id, "Ensaio exclusivo");

  const fanEmail = await createVerifiedAccount(page, "checkout-fa");
  await loginViaUi(page, fanEmail);
  await page.waitForURL((url) => !url.pathname.startsWith("/entrar"));

  // Perfil: post bloqueado oferece o plano certo.
  await page.goto(`/@${handle}`);
  const locked = page.getByRole("article").filter({ hasText: "Prévia: Ensaio exclusivo" });
  await expect(locked.getByRole("link", { name: "Assinar Bastidores para ver" })).toBeVisible();
  await expect(page.getByText("Texto exclusivo do plano.")).toHaveCount(0);

  await page.getByRole("link", { name: "Assinar Bastidores" }).first().click();
  await expect(page).toHaveURL(new RegExp(`/assinar/${plan.id}$`));
  await expect(page.getByRole("heading", { name: "Assinar", level: 1 })).toBeVisible();
  await expect(page.getByText(/Reembolso integral se você pedir em até 7 dias/)).toBeVisible();
  await expect(page.getByText(/O Pix vale por 24 horas/)).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.getByRole("button", { name: /Assinar por R\$\s14,90\/mês/ }).click();
  await expect(page).toHaveURL(/\/conta\/assinaturas\/[0-9a-f-]+$/);
  await expect(page.getByText("Aguardando pagamento")).toBeVisible();
  await expect(page.getByLabel("Código Pix copia e cola")).toHaveValue(/SANDBOX-PIX-NAO-PAGA-NADA/);
  await expectNoSeriousA11yViolations(page);

  // Ainda pendente: o post continua bloqueado.
  const subscriptionUrl = page.url();
  await page.goto(`/@${handle}`);
  await expect(page.getByText("Texto exclusivo do plano.")).toHaveCount(0);

  // O simulador faz o papel do provedor; o aviso passa pela fila e a tela se atualiza sozinha.
  await page.goto(subscriptionUrl);
  await page.getByRole("button", { name: "Simular pagamento aprovado" }).click();
  await expect(page.getByText("Assinatura ativa")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Código Pix copia e cola")).toHaveCount(0);

  await page.getByRole("link", { name: `Ver os posts de @${handle}` }).click();
  await expect(page.getByText("Texto exclusivo do plano.")).toBeVisible();

  // Nova tentativa no mesmo criador: a tela avisa que já existe assinatura.
  await page.goto(`/assinar/${plan.id}`);
  await expect(page.getByText("Você já tem uma assinatura com este criador.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Assinar por/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("criador não vê botão de pagar no próprio plano; cartão recusado não ativa", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const handle = `e2e_cs${Date.now().toString(36)}`;
  const creatorEmail = await createVerifiedAccount(page, "checkout-self");
  await makeCreator(creatorEmail, handle);
  await approveKyc(handle);
  const plan = await createPlan(handle, "Apoio", 990);
  await loginViaUi(page, creatorEmail);
  await page.waitForURL((url) => !url.pathname.startsWith("/entrar"));
  await page.goto(`/assinar/${plan.id}`);
  await expect(page.getByText("Você não pode assinar o seu próprio perfil.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Assinar por/ })).toHaveCount(0);
  await logoutViaUi(page);

  const cardEmail = await createVerifiedAccount(page, "checkout-card");
  await loginViaUi(page, cardEmail);
  await page.waitForURL((url) => !url.pathname.startsWith("/entrar"));
  await page.goto(`/assinar/${plan.id}`);
  await page.getByLabel("Cartão de crédito").check();
  await page.getByLabel("Cartão de teste recusado").check();
  await page.getByRole("button", { name: /Assinar por R\$\s9,90\/mês/ }).click();
  await expect(page.getByText("Pagamento não confirmado")).toBeVisible();
  await expect(page.getByText("Encerrada")).toBeVisible();
  await page.getByRole("link", { name: "Tentar de novo" }).click();
  await expect(page).toHaveURL(new RegExp(`/assinar/${plan.id}$`));
});

test("assinante cancela em dois cliques, desfaz o cancelamento e vê tudo na lista", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchBrowserErrors(page);
  const handle = `e2e_cc${Date.now().toString(36)}`;
  const creatorEmail = await createVerifiedAccount(page, "cancel-criador");
  await makeCreator(creatorEmail, handle);
  await approveKyc(handle);
  const plan = await createPlan(handle, "Clube", 1990);

  const fanEmail = await createVerifiedAccount(page, "cancel-fa");
  await loginViaUi(page, fanEmail);
  await page.waitForURL((url) => !url.pathname.startsWith("/entrar"));
  await page.goto(`/assinar/${plan.id}`);
  await page.getByLabel("Cartão de crédito").check();
  await page.getByLabel("Cartão de teste aprovado").check();
  await page.getByRole("button", { name: /Assinar por R\$\s19,90\/mês/ }).click();
  await expect(page.getByText("Assinatura ativa")).toBeVisible();

  // A lista fica no menu da conta.
  await page.goto("/conta");
  await page.getByRole("link", { name: "Assinaturas" }).first().click();
  await expect(page).toHaveURL(/\/conta\/assinaturas$/);
  await expect(page.getByRole("heading", { name: "Minhas assinaturas", level: 1 })).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: "Clube" });
  await expect(row.getByText("Ativa", { exact: true })).toBeVisible();
  await expect(row.getByText(/Próxima cobrança em/)).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  // Dois cliques: botão e confirmação. Fechar o diálogo não cancela nada.
  await row.getByRole("button", { name: "Cancelar assinatura" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Cancelar a assinatura?" });
  await expect(dialog.getByText(/pode desfazer o cancelamento/)).toBeVisible();
  await dialog.getByRole("button", { name: "Manter assinatura" }).click();
  await expect(row.getByText("Ativa", { exact: true })).toBeVisible();

  await row.getByRole("button", { name: "Cancelar assinatura" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Sim, cancelar" }).click();
  await expect(row.getByText("Cancelada (acesso até o fim do período)")).toBeVisible();
  await expect(row.getByText(/Acesso até/)).toBeVisible();

  // Na página da assinatura, o aviso explica até quando vale; dá para desfazer.
  await row.getByRole("link", { name: "Ver detalhes" }).click();
  await expect(page.getByText(/Seu acesso continua até/)).toBeVisible();
  await page.getByRole("button", { name: "Desfazer cancelamento" }).click();
  await expect(page.getByText("Assinatura ativa")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancelar assinatura" })).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  expect(errors).toEqual([]);
});
