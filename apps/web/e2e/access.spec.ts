import { expect, test } from "@playwright/test";
import { promoteToAdmin, resetInviteOnly } from "./support/db";
import {
  createVerifiedAccount,
  enableTwoFactor,
  expectNoSeriousA11yViolations,
  loginViaUi,
  PASSWORD,
  registerViaUi,
  uniqueEmail,
  watchBrowserErrors,
} from "./support/helpers";

// A flag vale para a suíte inteira: sempre volta a desligada.
test.afterEach(async () => {
  await resetInviteOnly();
});

test("super administrador fecha o cadastro para convidados e convida e-mails (Fase 6)", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const errors = watchBrowserErrors(page);
  const invited = uniqueEmail("convidado");
  const outsider = uniqueEmail("de-fora");

  const adminEmail = await createVerifiedAccount(page, "acesso-super");
  await promoteToAdmin(adminEmail, "SUPER_ADMIN");
  await loginViaUi(page, adminEmail);
  await expect(page).toHaveURL(/\/conta$/);
  await enableTwoFactor(page, new Set());

  await page.goto("/admin/acesso");
  await expect(page.getByRole("heading", { name: "Acesso ao cadastro", level: 1 })).toBeVisible();
  await expect(page.getByText("Aberto para todos")).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  const close = page.getByRole("button", { name: "Fechar para convidados" });
  await expect(close).toBeDisabled();
  await page.getByLabel("Motivo").fill("Lançamento para a primeira turma");
  await close.click();
  await expect(page.getByText("Cadastro fechado: só convidados criam conta.")).toBeVisible();
  await expect(page.getByText("Só convidados", { exact: true })).toBeVisible();

  await page.getByLabel("E-mails").fill(`${invited.toUpperCase()}\n${invited}`);
  await page.getByLabel("Observação").fill("Primeira turma");
  await page.getByRole("button", { name: "Convidar 1 e-mail" }).click();
  await expect(page.getByText("1 e-mail incluído.")).toBeVisible();
  const row = page.getByRole("row", { name: new RegExp(invited) });
  await expect(row.getByText("Aguardando cadastro")).toBeVisible();
  expect(errors).toEqual([]);

  // Quem não foi convidado vê o motivo no próprio campo de e-mail.
  const visitor = await browser.newContext();
  const visitorPage = await visitor.newPage();
  await visitorPage.goto("/criar-conta");
  await visitorPage.getByLabel("Nome").fill("Pessoa de Fora");
  await visitorPage.getByLabel("E-mail").fill(outsider);
  await visitorPage.getByLabel("Senha", { exact: true }).fill(PASSWORD);
  await visitorPage.getByLabel("Data de nascimento").fill("1990-05-10");
  await visitorPage.getByRole("checkbox", { name: /Li e aceito/ }).check();
  await visitorPage.getByRole("checkbox", { name: /18 anos ou mais/ }).check();
  await visitorPage.getByRole("button", { name: "Criar conta" }).click();
  await expect(
    visitorPage.getByText("No momento, o cadastro está aberto só para convidados.", {
      exact: false,
    }),
  ).toBeVisible();

  // O convidado cria a conta normalmente.
  await registerViaUi(visitorPage, invited);
  await visitor.close();

  await page.reload();
  await expect(
    page.getByRole("row", { name: new RegExp(invited) }).getByText("Conta criada"),
  ).toBeVisible();
});
