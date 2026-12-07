import { expect, test } from "@playwright/test";
import { makeCreator } from "./support/db";
import {
  createVerifiedAccount,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

test("post com outra pessoa exige autorização, e revogar tira o post do ar (§15.1)", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchBrowserErrors(page);
  const stamp = Date.now().toString(36);
  const handle = `pessoas${stamp}`;
  const title = `Ensaio a dois ${stamp}`;
  const person = `Ana Teste ${stamp}`;

  const email = await createVerifiedAccount(page, "pessoas");
  await makeCreator(email, handle);
  await loginViaUi(page, email);
  await page.waitForURL((url) => !url.pathname.startsWith("/entrar"));

  // Post marcado com outras pessoas, sem autorização: não publica.
  await page.goto("/criador/posts/novo");
  await expect(page.getByRole("heading", { name: "Novo post", level: 1 })).toBeVisible();
  await page.getByLabel("Título (opcional)").fill(title);
  await page.getByLabel("Texto", { exact: true }).fill("Fotos do ensaio com a Ana.");
  await page.getByLabel("Outras pessoas também aparecem").check();
  await expect(page.getByText("Você ainda não registrou nenhuma autorização.")).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  await page.getByRole("button", { name: "Publicar agora" }).click();
  const dialog = page.getByRole("dialog", { name: "Política de Conteúdo" });
  await dialog.getByLabel("Li e aceito a Política de Conteúdo").check();
  await dialog.getByRole("button", { name: "Aceitar e publicar" }).click();
  await expect(
    page.getByText("Escolha quem aparece no post ou marque que não aparece mais ninguém."),
  ).toBeVisible();
  await page.waitForURL(/\/criador\/posts\/[0-9a-f-]+/);
  const editorUrl = page.url();

  // Registra a autorização.
  await page.goto("/criador/pessoas");
  await expect(page.getByRole("heading", { name: "Pessoas autorizadas", level: 1 })).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  const submit = page.getByRole("button", { name: "Registrar autorização" });
  await page.getByLabel("Nome completo da pessoa").fill(person);
  await expect(submit).toBeDisabled();
  await page.getByLabel("Confirmo que esta pessoa tem 18 anos ou mais.").check();
  await page.getByLabel("Confirmo que esta pessoa autorizou o uso da imagem").check();
  await submit.click();
  await expect(page.getByText(person, { exact: true })).toBeVisible();

  // Liga a pessoa ao post e publica.
  await page.goto(editorUrl);
  await page.getByLabel(person).check();
  await page.getByRole("button", { name: "Publicar agora" }).click();
  await expect(page).toHaveURL(/\/criador\/posts$/);
  await expect(page.getByRole("cell", { name: title, exact: true })).toBeVisible();

  // O nome da pessoa não aparece no perfil público.
  await page.goto(`/@${handle}`);
  await expect(page.getByText(title)).toBeVisible();
  await expect(page.getByText(person)).toHaveCount(0);

  // Revogar tira o post do ar.
  await page.goto("/criador/pessoas");
  const card = page.getByRole("listitem").filter({ hasText: person });
  await expect(card.getByText("1 post")).toBeVisible();
  await card.getByRole("button", { name: "Revogar" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Revogar a autorização?" });
  await confirm.getByRole("button", { name: "Revogar autorização" }).click();
  await expect(page.getByText("Autorização revogada. 1 post saiu do ar.")).toBeVisible();
  await expect(card.getByText("autorização revogada")).toBeVisible();

  await page.goto(`/@${handle}`);
  await expect(page.getByText(title)).toHaveCount(0);
  expect(errors).toEqual([]);
});
