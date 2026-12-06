import { expect, test } from "@playwright/test";
import { approveKyc, makeCreator, setCreatorDetails } from "./support/db";
import {
  createVerifiedAccount,
  expectNoSeriousA11yViolations,
  loginViaUi,
  watchBrowserErrors,
} from "./support/helpers";

function uniqueHandle(): string {
  return `e2e_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Palavra só de letras, única por execução (o banco de teste guarda execuções antigas). */
function uniqueWord(): string {
  return Array.from({ length: 9 }, () =>
    String.fromCharCode(97 + Math.floor(Math.random() * 26)),
  ).join("");
}

test("visitante busca, filtra por categoria e chega ao perfil; perfil em configuração não aparece @mobile", async ({
  page,
  browser,
}) => {
  const word = uniqueWord();
  const handle = uniqueHandle();
  const pending = uniqueHandle();
  const email = await createVerifiedAccount(page, "busca");
  await makeCreator(email, handle);
  await setCreatorDetails(handle, {
    publicName: `Ateliê de Cerâmica ${word}`,
    bio: `Peças feitas à mão. ${word}`,
    categorySlugs: ["arte-e-ilustracao"],
  });
  await approveKyc(handle);
  const pendingEmail = await createVerifiedAccount(page, "busca-pendente");
  await makeCreator(pendingEmail, pending);
  await setCreatorDetails(pending, {
    publicName: `Pendente ${word}`,
    bio: word,
    categorySlugs: ["arte-e-ilustracao"],
  });

  // Visitante sem sessão.
  const context = await browser.newContext();
  const visitor = await context.newPage();
  const errors = watchBrowserErrors(visitor);
  await visitor.goto("/");
  await visitor.getByRole("link", { name: "Explorar criadores" }).click();
  await expect(visitor).toHaveURL(/\/explorar$/);

  const main = visitor.locator("main");
  // Sem acento e com a palavra única: acha o perfil ativo e não o pendente.
  await main.getByLabel("Buscar", { exact: true }).fill(`ceramica ${word}`);
  await main.getByRole("button", { name: "Buscar" }).click();
  await expect(visitor).toHaveURL(new RegExp(`q=ceramica`));
  await expect(
    main.getByRole("heading", { name: `Resultados para "ceramica ${word}"` }),
  ).toBeVisible();
  await expect(main.getByRole("link", { name: `Ateliê de Cerâmica ${word}` })).toBeVisible();
  await expect(main.getByText(`Pendente ${word}`)).toHaveCount(0);
  await expectNoSeriousA11yViolations(visitor);
  // Página de busca filtrada não é indexável.
  await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

  // Categoria: a página própria lista o criador.
  await visitor.goto("/categorias/arte-e-ilustracao");
  await expect(main.getByRole("heading", { name: "Arte e ilustração", level: 1 })).toBeVisible();
  await expect(visitor.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    /\/categorias\/arte-e-ilustracao$/,
  );
  await expect(main.getByRole("link", { name: `Ateliê de Cerâmica ${word}` })).toBeVisible();
  await expect(main.getByText(`Pendente ${word}`)).toHaveCount(0);
  await expectNoSeriousA11yViolations(visitor);

  await main.getByRole("link", { name: `Ateliê de Cerâmica ${word}` }).click();
  await expect(visitor).toHaveURL(new RegExp(`/@${handle}$`));
  await expect(
    visitor.getByRole("heading", { name: `Ateliê de Cerâmica ${word}`, level: 1 }),
  ).toBeVisible();

  const missing = await visitor.goto("/categorias/nao-existe");
  expect(missing?.status()).toBe(404);
  expect(errors).toEqual([]);
  await context.close();
});

test("SEO: robots.txt fora de produção, sitemap só com perfis encontráveis e painéis com noindex", async ({
  page,
  request,
}) => {
  const handle = uniqueHandle();
  const pending = uniqueHandle();
  const email = await createVerifiedAccount(page, "sitemap");
  await makeCreator(email, handle);
  await approveKyc(handle);
  await makeCreator(await createVerifiedAccount(page, "sitemap-pendente"), pending);

  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toMatch(/Disallow: \/\s*$/m);

  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain(`/@${handle}</loc>`);
  expect(sitemap).not.toContain(`/@${pending}<`);
  expect(sitemap).toContain("/categorias/musica</loc>");
  expect(sitemap).not.toContain("/posts");

  await loginViaUi(page, email);
  await page.waitForURL((url) => !url.pathname.startsWith("/entrar"));
  await page.goto("/criador");
  await expect(page.getByRole("heading", { name: "Painel do criador", level: 1 })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});
