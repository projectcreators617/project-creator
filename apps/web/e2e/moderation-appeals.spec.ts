import { expect, test } from "@playwright/test";
import { makeCreator, promoteToAdmin, removeByModeration } from "./support/db";
import {
  createVerifiedAccount,
  enableTwoFactor,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

test("criador contesta a retirada e outro moderador devolve o post (§15.2)", async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  const handle = `contesta${Date.now().toString(36)}`;
  const postTitle = `Post contestado ${handle}`;

  // Quem retirou o post: só existe no banco, não entra na tela.
  const removerContext = await browser.newContext();
  const removerEmail = await createVerifiedAccount(await removerContext.newPage(), "retirou");
  await removerContext.close();
  await promoteToAdmin(removerEmail);

  const errors = watchBrowserErrors(page);
  const creatorEmail = await createVerifiedAccount(page, "contesta");
  await makeCreator(creatorEmail, handle);
  const protocol = await removeByModeration(handle, postTitle, removerEmail);

  // 1) O criador vê a retirada e contesta.
  await loginViaUi(page, creatorEmail);
  await expect(page).toHaveURL(/\/conta$/);
  await page.goto("/criador/moderacao");
  await expect(page.getByRole("heading", { name: "Moderação", level: 1 })).toBeVisible();
  const card = page.getByRole("listitem").filter({ hasText: postTitle });
  await expect(card.getByText("Exposição de dados pessoais de terceiros")).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  const submit = card.getByRole("button", { name: "Enviar contestação" });
  await expect(submit).toBeDisabled();
  await card
    .getByLabel("Por que o post deve voltar?")
    .fill("As pessoas da foto autorizaram a publicação por escrito.");
  await submit.click();
  await expect(card.getByText("Em análise")).toBeVisible();
  await expect(submit).toHaveCount(0);
  expect(errors).toEqual([]);

  // 2) Outro moderador devolve o post.
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  const adminEmail = await createVerifiedAccount(admin, "revisa");
  await promoteToAdmin(adminEmail);
  await loginViaUi(admin, adminEmail);
  await expect(admin).toHaveURL(/\/conta$/);
  await enableTwoFactor(admin, new Set());
  await admin.goto("/admin/contestacoes");
  const item = admin.getByRole("listitem").filter({ hasText: protocol });
  await expect(item.getByText("As pessoas da foto autorizaram")).toBeVisible();
  await expectNoSeriousA11yViolations(admin);
  await item.getByRole("button", { name: "Decidir" }).click();
  const dialog = admin.getByRole("dialog", { name: `Contestação da denúncia ${protocol}` });
  // Confere antes de digitar: ao habilitar, o botão passa por uma transição de cor.
  await expectNoSeriousA11yViolations(admin);
  await dialog.getByLabel("Decisão").selectOption("REVERSE");
  await dialog.getByLabel("Nota para o criador").fill("Autorização conferida, o post volta.");
  await dialog.getByRole("button", { name: "Registrar decisão" }).click();
  await expect(admin.getByText("Decisão registrada.")).toBeVisible();
  await expect(admin.getByText(protocol)).toHaveCount(0);
  await adminContext.close();

  // 3) O criador vê a resposta, e o post voltou ao perfil.
  await page.reload();
  await expect(card.getByText("Post devolvido")).toBeVisible();
  await expect(card.getByText("Autorização conferida, o post volta.")).toBeVisible();
  await page.goto(`/@${handle}`);
  await expect(page.locator("article").filter({ hasText: postTitle }).first()).toBeVisible();
  expect(errors).toEqual([]);
});
