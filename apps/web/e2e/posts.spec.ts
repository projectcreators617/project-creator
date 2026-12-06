import { expect, test, type Page } from "@playwright/test";
import { approveKyc, makeCreator, postIdsByTitle } from "./support/db";
import {
  createVerifiedAccount,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

/** PNG de 1×1 válido: o worker gera as variantes a partir dele. */
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

async function signIn(page: Page, email: string): Promise<void> {
  await loginViaUi(page, email);
  await page.waitForURL((url) => !url.pathname.startsWith("/entrar"));
}

async function attachImage(page: Page, inputId: string, name: string): Promise<void> {
  await page
    .locator(`#${inputId}`)
    .setInputFiles({ name, mimeType: "image/png", buffer: TINY_PNG });
}

test("critério de saída: post público e exclusivo, exclusivo bloqueado inclusive por URL direta", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const errors = watchBrowserErrors(page);
  const stamp = Date.now().toString(36);
  const handle = `e2e_p${stamp}`;
  const publicTitle = `Aquarela aberta ${stamp}`;
  const secretTitle = `Bastidores secretos ${stamp}`;
  const secretText = `Texto exclusivo secreto ${stamp}`;

  const email = await createVerifiedAccount(page, "posts");
  await makeCreator(email, handle);
  await approveKyc(handle);
  await signIn(page, email);

  // Post público com imagem; a Política de Conteúdo é aceita na primeira publicação.
  await page.goto("/criador/posts");
  await expect(page.getByRole("heading", { name: "Posts", level: 1 })).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  await page.getByRole("link", { name: "Novo post" }).first().click();
  await expect(page.getByRole("heading", { name: "Novo post", level: 1 })).toBeVisible();
  await page.getByLabel("Título (opcional)").fill(publicTitle);
  await page.getByLabel("Texto", { exact: true }).fill("Pintura de **hoje**, com tinta aguada.");
  await attachImage(page, "post-media", "aquarela.png");
  await expect(page.getByRole("img", { name: "Imagem 1" })).toBeVisible({ timeout: 30_000 });
  await expectNoSeriousA11yViolations(page);
  await page.getByRole("button", { name: "Publicar agora" }).click();

  const dialog = page.getByRole("dialog", { name: "Política de Conteúdo" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Aceitar e publicar" }).click();
  await expect(dialog.getByText("Marque a caixa para aceitar.")).toBeVisible();
  await dialog.getByLabel("Li e aceito a Política de Conteúdo").check();
  await dialog.getByRole("button", { name: "Aceitar e publicar" }).click();
  await expect(page).toHaveURL(/\/criador\/posts$/);
  await expect(page.getByRole("cell", { name: publicTitle, exact: true })).toBeVisible();

  // Post exclusivo com prévia escolhida pelo criador.
  await page.getByRole("link", { name: "Novo post" }).first().click();
  await page.getByLabel("Título (opcional)").fill(secretTitle);
  await page.getByLabel("Texto", { exact: true }).fill(secretText);
  await page.getByLabel("Só assinantes", { exact: true }).check();
  await page.getByLabel("Título da prévia").fill("Prévia dos bastidores");
  await page.getByLabel("Trecho da prévia").fill("Um gostinho do processo.");
  await attachImage(page, "post-media", "segredo.png");
  await expect(page.getByRole("img", { name: "Imagem 1" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Publicar agora" }).click();
  await expect(page).toHaveURL(/\/criador\/posts$/);
  await expect(page.getByRole("cell", { name: secretTitle, exact: true })).toBeVisible();

  // Visitante: vê o público completo e o exclusivo só como prévia bloqueada.
  const visitor = await browser.newContext();
  const visitorPage = await visitor.newPage();
  const visitorErrors = watchBrowserErrors(visitorPage);
  await visitorPage.goto(`/@${handle}`);
  const main = visitorPage.locator("main");
  await expect(main.getByRole("heading", { name: publicTitle })).toBeVisible();
  await expect(main.getByText("hoje", { exact: true })).toBeVisible();
  await expect(main.getByRole("img", { name: "Imagem 1 de 1 do post" })).toBeVisible();
  await expect(main.getByRole("heading", { name: "Prévia dos bastidores" })).toBeVisible();
  await expect(main.getByText("Exclusivo", { exact: true })).toBeVisible();
  const html = await visitorPage.content();
  expect(html).not.toContain(secretText);
  expect(html).not.toContain(secretTitle);
  await expectNoSeriousA11yViolations(visitorPage);

  // URL direta da mídia exclusiva: recusada sem permissão.
  const { postId, mediaId } = await postIdsByTitle(secretTitle);
  const direct = await visitorPage.request.get(`/api/v1/posts/${postId}/media/${mediaId}/url`);
  expect(direct.status()).toBe(403);
  const single = await visitorPage.request.get(`/api/v1/posts/${postId}`);
  const body = await single.text();
  expect(body).not.toContain(secretText);
  expect(body).not.toContain(mediaId);
  expect(visitorErrors).toEqual([]);
  await visitor.close();

  // O próprio criador vê o exclusivo completo no perfil.
  await page.goto(`/@${handle}`);
  await expect(page.locator("main").getByText(secretText)).toBeVisible();
  const owned = await page.request.get(`/api/v1/posts/${postId}/media/${mediaId}/url`);
  expect(owned.status()).toBe(200);
  expect(errors).toEqual([]);
});

/** Só o cabeçalho de um MP4: basta para a conferência de tipo (vídeo não é transcodificado, D64). */
const TINY_MP4 = Buffer.concat([
  Buffer.from([0, 0, 0, 0x20]),
  Buffer.from("ftypisom", "latin1"),
  Buffer.alloc(24),
]);

test("capa de vídeo escolhida pelo criador aparece no post publicado (D64)", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const stamp = Date.now().toString(36);
  const handle = `e2e_v${stamp}`;
  const title = `Vídeo com capa ${stamp}`;

  const email = await createVerifiedAccount(page, "video");
  await makeCreator(email, handle);
  await signIn(page, email);

  await page.goto("/criador/posts/novo");
  await expect(page.getByRole("heading", { name: "Novo post", level: 1 })).toBeVisible();
  await page.getByLabel("Título (opcional)").fill(title);
  await page
    .locator("#post-media")
    .setInputFiles({ name: "aula.mp4", mimeType: "video/mp4", buffer: TINY_MP4 });
  const cover = page.getByRole("region", { name: "Capa do vídeo" });
  await expect(cover).toBeVisible({ timeout: 30_000 });
  await expect(cover.getByText("Sem capa: aparece o primeiro quadro.")).toBeVisible();
  // Vídeo sai sem conversão (D64): o editor avisa sobre os dados internos do arquivo.
  await expect(page.getByText(/publicado como foi enviado/)).toBeVisible();
  await cover
    .locator('input[type="file"]')
    .setInputFiles({ name: "capa.png", mimeType: "image/png", buffer: TINY_PNG });
  await expect(cover.getByRole("img", { name: "Capa do vídeo" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Vídeo", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expectNoSeriousA11yViolations(page);

  await page.getByRole("button", { name: "Publicar agora" }).click();
  const dialog = page.getByRole("dialog", { name: "Política de Conteúdo" });
  await dialog.getByLabel("Li e aceito a Política de Conteúdo").check();
  await dialog.getByRole("button", { name: "Aceitar e publicar" }).click();
  await expect(page).toHaveURL(/\/criador\/posts$/);

  // Quem visita vê o vídeo com a capa escolhida (URL assinada e curta).
  const visitor = await browser.newContext();
  const visitorPage = await visitor.newPage();
  await visitorPage.goto(`/@${handle}`);
  const video = visitorPage.locator("main video");
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute("poster", /\/api\/v1\/storage\/local\//);
  const poster = await video.getAttribute("poster");
  expect((await visitorPage.request.get(poster ?? "")).status()).toBe(200);
  await visitor.close();
});
