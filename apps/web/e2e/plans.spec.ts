import { expect, test } from "@playwright/test";
import { approveKyc, makeCreator } from "./support/db";
import {
  createVerifiedAccount,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

test("criador cria, edita, desativa e reativa plano; visitante vê só depois da verificação", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const errors = watchBrowserErrors(page);
  const handle = `e2e_pl${Date.now().toString(36)}`;
  const email = await createVerifiedAccount(page, "plans");
  await makeCreator(email, handle);
  await loginViaUi(page, email);
  await page.waitForURL((url) => !url.pathname.startsWith("/entrar"));

  await page.goto("/criador/planos");
  await expect(page.getByRole("heading", { name: "Planos", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Você ainda não tem planos" })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  // Novo plano: preço abaixo do mínimo é recusado pela API, com a mensagem no campo.
  await page.getByRole("link", { name: "Novo plano" }).first().click();
  await expect(page.getByRole("heading", { name: "Novo plano", level: 1 })).toBeVisible();
  await page.getByLabel("Nome do plano").fill("Apoiador");
  await page.getByLabel("Preço por mês (R$)").fill("4,99");
  await page.getByLabel("Benefício 1").fill("Posts exclusivos");
  await page.getByRole("button", { name: "Adicionar benefício" }).click();
  await page.getByLabel("Benefício 2").fill("Bastidores semanais");
  await expectNoSeriousA11yViolations(page);
  await page.getByRole("button", { name: "Salvar plano" }).click();
  await expect(
    page.getByText(/O preço precisa ficar entre R\$\s5,00 e R\$\s1\.000,00/),
  ).toBeVisible();

  await page.getByLabel("Preço por mês (R$)").fill("19,90");
  await page.getByRole("button", { name: "Salvar plano" }).click();
  await expect(page).toHaveURL(/\/criador\/planos$/);
  await expect(page.getByRole("heading", { name: "Apoiador", level: 2 })).toBeVisible();
  await expect(page.getByText(/R\$\s19,90/)).toBeVisible();
  await expect(page.getByText("1 de 5 planos ativos", { exact: false })).toBeVisible();
  await expect(page.getByText(/só aparecem no perfil depois que sua identidade/)).toBeVisible();

  // Editar o preço: aviso de que quem assina mantém o preço atual.
  await page.getByRole("link", { name: "Editar Apoiador" }).click();
  await expect(page.getByText(/Quem já assina continua pagando o preço atual/)).toBeVisible();
  await page.getByLabel("Preço por mês (R$)").fill("24,90");
  await page.getByRole("button", { name: "Salvar plano" }).click();
  await expect(page).toHaveURL(/\/criador\/planos$/);
  await expect(page.getByText(/R\$\s24,90/)).toBeVisible();

  // Antes da verificação, o perfil público não mostra planos.
  const visitor = await browser.newContext();
  const visitorPage = await visitor.newPage();
  await visitorPage.goto(`/@${handle}`);
  await expect(visitorPage.getByText(`@${handle}`)).toBeVisible();
  await expect(visitorPage.getByRole("heading", { name: "Planos de assinatura" })).toHaveCount(0);

  // Verificado: o plano aparece com preço e benefícios.
  await approveKyc(handle);
  await visitorPage.reload();
  const plans = visitorPage.getByRole("region", { name: "Planos de assinatura" });
  await expect(plans.getByRole("heading", { name: "Apoiador" })).toBeVisible();
  await expect(plans.getByText(/R\$\s24,90/)).toBeVisible();
  await expect(
    plans.getByRole("list", { name: "Benefícios do plano Apoiador" }).getByRole("listitem"),
  ).toHaveCount(2);
  await expectNoSeriousA11yViolations(visitorPage);

  // Desativar (com confirmação) tira o plano do perfil; reativar devolve.
  await page.getByRole("button", { name: "Desativar Apoiador" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Desativar o plano?" });
  await confirm.getByRole("button", { name: "Desativar" }).click();
  await expect(page.getByText("Desativado", { exact: true })).toBeVisible();
  await visitorPage.reload();
  await expect(visitorPage.getByRole("heading", { name: "Planos de assinatura" })).toHaveCount(0);
  await page.getByRole("button", { name: "Reativar Apoiador" }).click();
  await expect(page.getByText("Ativo", { exact: true })).toBeVisible();
  await visitor.close();

  // O checklist do painel marca a etapa do primeiro plano.
  await page.goto("/criador");
  // Perfil incompleto; identidade e plano concluídos.
  await expect(page.getByText("2 de 4")).toBeVisible();
  expect(errors).toEqual([]);
});
