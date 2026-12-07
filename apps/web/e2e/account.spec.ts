import { expect, test } from "@playwright/test";
import {
  createVerifiedAccount,
  expectNoSeriousA11yViolations,
  freshTotp,
  linkFromEmail,
  loginViaUi,
  logoutViaUi,
  PASSWORD,
  watchBrowserErrors,
  errorAlert,
} from "./support/helpers";

test.describe("área logada", () => {
  test("sem sessão, /conta leva ao login (e a API recusa)", async ({ page, request }) => {
    await page.goto("/conta");
    await expect(page).toHaveURL(/\/entrar$/);
    const response = await request.get("/api/v1/auth/session");
    expect(response.status()).toBe(401);
  });

  test("verificação em duas etapas: ativar, entrar com código e com código de recuperação", async ({
    page,
  }) => {
    const errors = watchBrowserErrors(page);
    const email = await createVerifiedAccount(page, "2fa");
    await loginViaUi(page, email);
    await expect(page).toHaveURL(/\/conta$/);
    await expectNoSeriousA11yViolations(page);

    // Ativação: senha, QR Code + chave, código do aplicativo.
    await page.getByRole("button", { name: "Ativar verificação em duas etapas" }).click();
    await page.locator("#tf-password").fill(PASSWORD);
    await page.getByRole("button", { name: "Continuar" }).click();
    await expect(
      page.getByRole("img", { name: "QR Code para adicionar a conta ao aplicativo autenticador" }),
    ).toBeVisible();
    const secret = (await page.locator("code").textContent()) ?? "";
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);

    await page.getByLabel("Código de 6 dígitos mostrado no aplicativo").fill("000000");
    await page.getByRole("button", { name: "Ativar", exact: true }).click();
    await expect(page.getByText("Código inválido.", { exact: false })).toBeVisible();

    const used = new Set<string>(["000000"]);
    await page
      .getByLabel("Código de 6 dígitos mostrado no aplicativo")
      .fill(await freshTotp(secret, used));
    await page.getByRole("button", { name: "Ativar", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Seus códigos de recuperação" })).toBeVisible();
    const codes = await page.locator("ul.font-mono li").allTextContents();
    expect(codes).toHaveLength(10);
    await page.getByRole("button", { name: "Já guardei os códigos" }).click();
    await expect(page.getByText(/^Ativada\./)).toBeVisible();
    await logoutViaUi(page);

    // Login: senha + código do aplicativo.
    await loginViaUi(page, email);
    await expect(page.getByRole("heading", { name: "Verificação em duas etapas" })).toBeVisible();
    await page.getByLabel("Código", { exact: true }).fill(await freshTotp(secret, used));
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await expect(page).toHaveURL(/\/conta$/);
    await logoutViaUi(page);

    // Login: senha + código de recuperação (vale uma vez só).
    const recovery = codes[0] ?? "";
    await loginViaUi(page, email);
    await page.getByLabel("Código", { exact: true }).fill(recovery);
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await expect(page).toHaveURL(/\/conta$/);
    await logoutViaUi(page);

    await loginViaUi(page, email);
    await page.getByLabel("Código", { exact: true }).fill(recovery);
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await expect(errorAlert(page)).toBeVisible();
    await expect(page).toHaveURL(/\/entrar$/);
    expect(errors).toEqual([]);
  });

  test("troca de e-mail confirmada pelo link enviado ao novo endereço", async ({ page }) => {
    const email = await createVerifiedAccount(page, "troca-origem");
    const newEmail = email.replace("troca-origem", "troca-destino");
    await loginViaUi(page, email);
    await expect(page).toHaveURL(/\/conta$/);

    await page.getByLabel("Novo e-mail").fill(newEmail);
    await page.locator("#ce-current").fill(PASSWORD);
    await page.getByRole("button", { name: "Enviar confirmação" }).click();
    await expect(
      page.getByText("Enviamos um link de confirmação para o novo e-mail.", { exact: false }),
    ).toBeVisible();

    // Com a sessão aberta: a confirmação também exige o token CSRF (enviado pelo site).
    await page.goto(
      await linkFromEmail(newEmail, "Confirme seu novo e-mail", "/confirmar-novo-email"),
    );
    await page.getByRole("button", { name: "Confirmar novo e-mail" }).click();
    await expect(page.getByRole("main").getByRole("status")).toHaveText("E-mail alterado.");

    await page.goto("/conta");
    await expect(page.getByText(newEmail, { exact: false })).toBeVisible();
    await logoutViaUi(page);
    await loginViaUi(page, newEmail);
    await expect(page).toHaveURL(/\/conta$/);
  });

  test("sair dos outros dispositivos encerra a outra sessão de verdade", async ({
    page,
    browser,
  }) => {
    const email = await createVerifiedAccount(page, "sessoes");
    await loginViaUi(page, email);
    await expect(page).toHaveURL(/\/conta$/);

    // Segundo "dispositivo": outro contexto do navegador, com cookies próprios.
    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await loginViaUi(otherPage, email);
    await expect(otherPage).toHaveURL(/\/conta$/);

    await page.reload();
    await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(2);
    await page.getByRole("button", { name: "Sair de todos os outros dispositivos" }).click();
    await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await expect(page.getByText("As outras sessões foram encerradas.")).toBeVisible();
    await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1);

    const check = await otherPage.request.get("/api/v1/auth/session");
    expect(check.status()).toBe(401);
    await other.close();
  });

  test("esqueci a senha: link por e-mail, nova senha, link não vale duas vezes", async ({
    page,
  }) => {
    const email = await createVerifiedAccount(page, "reset");
    await page.goto("/esqueci-a-senha");
    await page.getByLabel("E-mail").fill(email);
    await page.getByRole("button", { name: "Enviar link" }).click();
    await expect(page.getByRole("main").getByRole("status")).toBeVisible();

    const link = await linkFromEmail(email, "Redefinição de senha", "/redefinir-senha");
    await page.goto(link);
    await page.getByLabel("Nova senha", { exact: true }).fill("Maresia-verde-77");
    await page.getByLabel("Repita a nova senha").fill("Maresia-verde-78");
    await page.getByRole("button", { name: "Salvar nova senha" }).click();
    await expect(page.getByText("As senhas não são iguais.")).toBeVisible();
    await page.getByLabel("Repita a nova senha").fill("Maresia-verde-77");
    await page.getByRole("button", { name: "Salvar nova senha" }).click();
    await expect(
      page.getByText("Por segurança, você saiu de todos os dispositivos."),
    ).toBeVisible();

    // O mesmo link de novo: recusado.
    await page.goto("/");
    await page.goto(link);
    await page.getByLabel("Nova senha", { exact: true }).fill("Outra-senha-forte-91");
    await page.getByLabel("Repita a nova senha").fill("Outra-senha-forte-91");
    await page.getByRole("button", { name: "Salvar nova senha" }).click();
    await expect(errorAlert(page)).toHaveText("Este link é inválido ou expirou. Peça um novo.");

    await loginViaUi(page, email, PASSWORD);
    await expect(errorAlert(page)).toHaveText("E-mail ou senha incorretos.");
    await loginViaUi(page, email, "Maresia-verde-77");
    await expect(page).toHaveURL(/\/conta$/);
  });
});

test("titular corrige o nome e a data de nascimento (§14)", async ({ page }) => {
  const errors = watchBrowserErrors(page);
  const email = await createVerifiedAccount(page, "correcao");
  await loginViaUi(page, email);
  await expect(page).toHaveURL(/\/conta$/);
  const section = page.locator("section").filter({ hasText: "Corrigir dados pessoais" });
  await section.getByLabel("Nome de exibição").fill("Nome Corrigido E2E");
  await section.getByLabel("Data de nascimento").fill("2015-01-01");
  await section.getByLabel("Senha atual").fill(PASSWORD);
  await section.getByRole("button", { name: "Salvar correção" }).click();
  await expect(
    section.getByText("É preciso ter 18 anos ou mais para usar a plataforma."),
  ).toBeVisible();

  await section.getByLabel("Data de nascimento").fill("1991-07-20");
  await section.getByLabel("Senha atual").fill(PASSWORD);
  await section.getByRole("button", { name: "Salvar correção" }).click();
  await expect(section.getByText("Dados atualizados.")).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  await page.reload();
  await expect(page.getByLabel("Nome de exibição")).toHaveValue("Nome Corrigido E2E");
  expect(errors).toEqual([]);
});
