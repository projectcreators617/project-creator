import { expect, test } from "@playwright/test";
import { approveKyc, createPublicPost, makeCreator, promoteToAdmin } from "./support/db";
import {
  createVerifiedAccount,
  enableTwoFactor,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

const PROTOCOL = /DEN-\d{4}-\d{8}/;

function uniqueHandle(): string {
  return `e2e_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

test("favoritos, denúncias com protocolo, central de notificações e fila da equipe", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const handle = uniqueHandle();
  const postTitle = `Post denunciável ${handle}`;
  await makeCreator(await createVerifiedAccount(page, "denunciado"), handle);
  await approveKyc(handle);
  await createPublicPost(handle, postTitle);

  // 1) Visitante denuncia o perfil e recebe protocolo.
  const visitorContext = await browser.newContext();
  const visitor = await visitorContext.newPage();
  const visitorErrors = watchBrowserErrors(visitor);
  await visitor.goto(`/@${handle}`);
  await visitor.getByRole("button", { name: "Denunciar perfil" }).click();
  const dialog = visitor.getByRole("dialog", { name: "Denunciar perfil" });
  await dialog.getByRole("button", { name: "Enviar denúncia" }).click();
  await expect(dialog.getByText("Escolha o motivo da denúncia.")).toBeVisible();
  await dialog.getByLabel("Spam").check();
  await dialog.getByLabel("Descrição").fill("Perfil publica propaganda repetida o dia todo.");
  await expectNoSeriousA11yViolations(visitor);
  await dialog.getByRole("button", { name: "Enviar denúncia" }).click();
  const sent = visitor.getByRole("dialog", { name: "Denúncia recebida" });
  await expect(sent.getByText(PROTOCOL)).toBeVisible();
  const visitorProtocol = (await sent.getByText(PROTOCOL).textContent())?.trim() ?? "";
  expect(visitorErrors).toEqual([]);
  await visitorContext.close();

  // 2) Usuário logado favorita e denuncia um post.
  const errors = watchBrowserErrors(page);
  const fanEmail = await createVerifiedAccount(page, "fa");
  await loginViaUi(page, fanEmail);
  await page.waitForURL((url) => !url.pathname.startsWith("/entrar"));
  await page.goto(`/@${handle}`);
  const favorite = page.getByRole("button", { name: "Favoritar" });
  await expect(favorite).toBeEnabled();
  await favorite.click();
  await expect(page.getByRole("button", { name: "Favoritado" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  const post = page.locator("article").filter({ hasText: postTitle });
  await post.getByRole("button", { name: "Denunciar post" }).click();
  const postDialog = page.getByRole("dialog", { name: "Denunciar post" });
  await postDialog.getByLabel("Fraude ou golpe").check();
  await postDialog.getByLabel("Descrição").fill("O post pede pagamento por fora da plataforma.");
  await postDialog.getByRole("button", { name: "Enviar denúncia" }).click();
  const postSent = page.getByRole("dialog", { name: "Denúncia recebida" });
  const postProtocol = (await postSent.getByText(PROTOCOL).textContent())?.trim() ?? "";
  expect(postProtocol).toMatch(PROTOCOL);
  await postSent.getByRole("button", { name: "Fechar" }).first().click();

  // Favoritos no painel.
  await page.goto("/conta/favoritos");
  const main = page.locator("main");
  await expect(main.getByRole("link", { name: "Criadora E2E" })).toBeVisible();
  await expectNoSeriousA11yViolations(page);

  // Central de notificações: o sino conta o aviso da denúncia.
  await page.getByRole("link", { name: "Notificações: 1 não lida" }).click();
  await expect(page).toHaveURL(/\/conta\/notificacoes$/);
  await expect(main.getByText(postProtocol, { exact: false })).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  await main.getByRole("button", { name: "Marcar todas como lidas" }).click();
  await expect(main.getByText("Tudo lido.")).toBeVisible();
  // O sino deixa de anunciar avisos não lidos.
  await expect(page.getByRole("link", { name: /não lida/ })).toHaveCount(0);

  // Minhas denúncias: só a do usuário (a do visitante não aparece).
  await page.goto("/conta/denuncias");
  await expect(main.getByText(postProtocol)).toBeVisible();
  await expect(main.getByText("Recebida")).toBeVisible();
  await expect(main.getByText(visitorProtocol)).toHaveCount(0);
  await expectNoSeriousA11yViolations(page);
  expect(errors).toEqual([]);

  // 3) Moderação vê as duas denúncias na fila e retira o post denunciado (ADR 0030).
  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  const adminEmail = await createVerifiedAccount(admin, "admin-denuncias");
  await promoteToAdmin(adminEmail);
  await loginViaUi(admin, adminEmail);
  await expect(admin).toHaveURL(/\/conta$/);
  await enableTwoFactor(admin, new Set());
  await admin.goto("/admin/denuncias");
  await expect(admin.getByText(visitorProtocol)).toBeVisible();
  await expect(admin.getByText(postProtocol)).toBeVisible();
  await expectNoSeriousA11yViolations(admin);

  const card = admin.getByRole("listitem").filter({ hasText: postProtocol });
  await card.getByRole("button", { name: "Decidir" }).click();
  const decision = admin.getByRole("dialog", { name: `Decidir a denúncia ${postProtocol}` });
  await decision.getByLabel("Decisão").selectOption("REMOVE_POST");
  await decision.getByLabel("Também advertir o criador").check();
  await decision.getByLabel("Motivo").fill("Pedido de pagamento fora da plataforma");
  await expectNoSeriousA11yViolations(admin);
  await decision.getByRole("button", { name: "Confirmar decisão" }).click();
  await expect(admin.getByText("Denúncia decidida.")).toBeVisible();
  await expect(admin.getByText(postProtocol)).toHaveCount(0);
  await adminContext.close();

  // Quem denunciou vê o resultado; o post saiu do perfil.
  await page.goto("/conta/denuncias");
  await expect(main.getByText("Resolvida")).toBeVisible();
  await page.goto(`/@${handle}`);
  await expect(page.locator("article").filter({ hasText: postTitle })).toHaveCount(0);
});
