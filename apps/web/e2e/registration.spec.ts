import { expect, test } from "@playwright/test";
import {
  confirmEmail,
  countEmails,
  expectNoSeriousA11yViolations,
  loginViaUi,
  logoutViaUi,
  PASSWORD,
  registerViaUi,
  uniqueEmail,
  watchBrowserErrors,
  errorAlert,
} from "./support/helpers";

test.describe("cadastro e confirmação de e-mail", () => {
  test("cria a conta, confirma o e-mail pelo link e entra @mobile", async ({ page }) => {
    const errors = watchBrowserErrors(page);
    const email = uniqueEmail("cadastro");

    await registerViaUi(page, email);
    await confirmEmail(page, email);
    // O token sai da barra de endereço assim que é lido.
    expect(page.url()).not.toContain("token");

    await loginViaUi(page, email);
    await expect(page).toHaveURL(/\/conta$/);
    await expect(page.getByText(`${email} (confirmado)`)).toBeVisible();
    await logoutViaUi(page);
    expect(errors).toEqual([]);
  });

  test("valida os campos no navegador e mostra as regras do servidor", async ({ page }) => {
    await page.goto("/criar-conta");
    await page.getByRole("button", { name: "Criar conta" }).click();
    await expect(page.getByText("Informe seu nome.")).toBeVisible();
    await expect(page.getByText("A senha precisa ter pelo menos 10 caracteres.")).toBeVisible();
    await expect(page.getByText("É preciso declarar que você tem 18 anos ou mais.")).toBeVisible();
    await expect(page.getByLabel("E-mail")).toHaveAttribute("aria-invalid", "true");

    // Menor de idade: só o servidor sabe a regra completa; o erro aparece no campo certo.
    await page.getByLabel("Nome").fill("Pessoa Menor");
    await page.getByLabel("E-mail").fill(uniqueEmail("menor"));
    await page.getByLabel("Senha", { exact: true }).fill(PASSWORD);
    const tooYoung = new Date();
    tooYoung.setFullYear(tooYoung.getFullYear() - 17);
    await page.getByLabel("Data de nascimento").fill(tooYoung.toISOString().slice(0, 10));
    await page.getByRole("checkbox", { name: /Li e aceito/ }).check();
    await page.getByRole("checkbox", { name: /18 anos ou mais/ }).check();
    await page.getByRole("button", { name: "Criar conta" }).click();
    await expect(
      page.getByText("É preciso ter 18 anos ou mais para usar a plataforma."),
    ).toBeVisible();
  });

  test("e-mail já cadastrado recebe a mesma resposta (não revela contas)", async ({ page }) => {
    const email = uniqueEmail("duplicado");
    await registerViaUi(page, email);
    await registerViaUi(page, email);
    // A pessoa dona do e-mail é avisada por e-mail; a tela não diz nada a quem tentou.
    await expect.poll(() => countEmails(email, "Confirme seu e-mail")).toBe(1);
  });

  test("link de confirmação inválido oferece um novo link", async ({ page }) => {
    await page.goto("/verificar-email#token=este-token-nao-existe-1234567890");
    await page.getByRole("button", { name: "Confirmar e-mail" }).click();
    await expect(errorAlert(page)).toHaveText("Este link é inválido ou expirou. Peça um novo.");
    await expect(page.getByRole("button", { name: "Enviar novo link" })).toBeVisible();
  });
});

test.describe("acessibilidade das telas públicas", () => {
  for (const path of [
    "/",
    "/criar-conta",
    "/entrar",
    "/esqueci-a-senha",
    "/verificar-email",
    "/redefinir-senha",
    "/termos",
    "/privacidade",
  ]) {
    test(`${path} sem violações graves @mobile`, async ({ page }) => {
      const errors = watchBrowserErrors(page);
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoSeriousA11yViolations(page);
      expect(errors).toEqual([]);
    });
  }
});
