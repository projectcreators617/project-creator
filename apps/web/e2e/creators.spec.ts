import { expect, test } from "@playwright/test";
import { promoteToAdmin, withdrawStaleApplications } from "./support/db";
import {
  createVerifiedAccount,
  enableTwoFactor,
  expectNoSeriousA11yViolations,
  loginViaUi,
  logoutViaUi,
  watchBrowserErrors,
} from "./support/helpers";

function uniqueHandle(): string {
  return `e2e_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

test("candidatura de criador: enviar, aprovar no admin e virar criador", async ({
  page,
  browser,
}) => {
  const errors = watchBrowserErrors(page);
  const handle = uniqueHandle();

  // Candidato envia a candidatura.
  const candidate = await createVerifiedAccount(page, "candidato");
  await loginViaUi(page, candidate);
  await page.getByRole("link", { name: "Tornar-se criador" }).first().click();
  await expect(page.getByRole("heading", { name: "Tornar-se criador", level: 1 })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await page.getByRole("button", { name: "Enviar candidatura" }).click();
  await expect(page.getByText("Escolha pelo menos uma categoria.")).toBeVisible();

  await page.getByLabel("Seu @ na plataforma").fill(handle);
  await page
    .getByLabel("O que você pretende publicar")
    .fill("Aulas semanais de violão para iniciantes, com partituras.");
  await page.getByLabel("Música").check();
  await page.getByRole("button", { name: "Adicionar link" }).click();
  await page.getByLabel("Nome do link 1").fill("Portfólio");
  await page.getByLabel("Endereço do link 1").fill("https://exemplo.com/portfolio");
  await page.getByRole("button", { name: "Enviar candidatura" }).click();
  await expect(page.getByText("Candidatura enviada. Avisaremos por e-mail.")).toBeVisible();
  await expect(page.getByText("Em análise")).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  // Administrador (com 2FA) aprova na fila.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  const adminEmail = await createVerifiedAccount(admin, "admin");
  await promoteToAdmin(adminEmail);
  await loginViaUi(admin, adminEmail);
  await expect(admin).toHaveURL(/\/conta$/);
  await enableTwoFactor(admin, new Set());

  await withdrawStaleApplications();
  await admin.goto("/admin/candidaturas");
  const card = admin.getByRole("listitem").filter({ hasText: `@${handle}` });
  await expect(card).toBeVisible();
  await expectNoSeriousA11yViolations(admin);
  await card.getByRole("button", { name: "Aprovar" }).click();
  await expect(admin.getByText(`Candidatura aprovada. Perfil @${handle} criado.`)).toBeVisible();
  await adminContext.close();

  // O candidato agora é criador.
  await page.reload();
  await expect(page.getByText(`Você já é criador: seu perfil é @${handle}.`)).toBeVisible();
  await logoutViaUi(page);
  expect(errors).toEqual([]);
});

test("painel administrativo recusa quem não é da equipe @mobile", async ({ page }) => {
  const email = await createVerifiedAccount(page, "nao-admin");
  await loginViaUi(page, email);
  await expect(page).toHaveURL(/\/conta$/);
  await page.goto("/admin/candidaturas");
  await expect(page.getByText("Esta área é só para a equipe da plataforma.")).toBeVisible();
  await expectNoSeriousA11yViolations(page);
});
