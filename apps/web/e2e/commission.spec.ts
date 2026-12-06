import { expect, test } from "@playwright/test";
import { makeCreator, promoteToAdmin } from "./support/db";
import {
  createVerifiedAccount,
  enableTwoFactor,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

test("super administrador define e remove a comissão de um criador, com histórico", async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const errors = watchBrowserErrors(page);

  // Criador em outro contexto: só precisa existir.
  const creatorContext = await browser.newContext();
  const creatorPage = await creatorContext.newPage();
  const handle = `e2e_cm${Date.now().toString(36)}`;
  const creatorEmail = await createVerifiedAccount(creatorPage, "comissao-criador");
  await makeCreator(creatorEmail, handle);
  await creatorContext.close();

  const adminEmail = await createVerifiedAccount(page, "comissao-admin");
  await promoteToAdmin(adminEmail, "SUPER_ADMIN");
  await loginViaUi(page, adminEmail);
  await expect(page).toHaveURL(/\/conta$/);
  await enableTwoFactor(page, new Set());

  await page.goto("/admin/comissao");
  await expect(
    page.getByRole("heading", { name: "Comissão da plataforma", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Comissão global" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Histórico da comissão global" })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  const lookup = page.getByRole("region", { name: "Comissão de um criador" });
  await lookup.getByLabel("@ do criador").fill(`@${handle}`);
  await lookup.getByRole("button", { name: "Abrir" }).click();
  await expect(lookup.getByText(/Segue a comissão global/)).toBeVisible();
  await expect(lookup.getByText("Este criador nunca teve comissão própria.")).toBeVisible();

  // Percentual inválido é recusado no formulário.
  await lookup.getByLabel("Novo percentual").fill("12,345");
  await lookup.getByLabel("Motivo").fill("Parceria de lançamento");
  await lookup.getByRole("button", { name: "Salvar comissão do criador" }).click();
  await expect(lookup.getByText(/Informe um percentual entre 0 e 100/)).toBeVisible();

  await lookup.getByLabel("Novo percentual").fill("10");
  await lookup.getByRole("button", { name: "Salvar comissão do criador" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Mudar a comissão deste criador?" });
  await expect(dialog.getByText(new RegExp(`@${handle} passa a ser 10%`))).toBeVisible();
  await dialog.getByRole("button", { name: "Confirmar mudança" }).click();
  await expect(page.getByText("Comissão do criador atualizada.")).toBeVisible();
  await expect(lookup.getByText("Comissão própria em vigor: 10%")).toBeVisible();
  const history = lookup.getByRole("table", { name: "Histórico do criador" });
  await expect(history.getByText("Parceria de lançamento")).toBeVisible();
  await expect(
    page.getByRole("table", { name: "Criadores com comissão própria" }).getByText(`@${handle}`),
  ).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  await lookup.getByRole("button", { name: "Voltar à comissão global" }).click();
  const clear = page.getByRole("alertdialog", { name: "Remover a comissão própria?" });
  await clear.getByRole("button", { name: "Confirmar mudança" }).click();
  await expect(page.getByText("O criador voltou a seguir a comissão global.")).toBeVisible();
  await expect(lookup.getByText(/Segue a comissão global/)).toBeVisible();
  await expect(history.getByText("Volta à global")).toBeVisible();

  expect(errors).toEqual([]);
});
