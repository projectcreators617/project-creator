import { randomInt } from "node:crypto";
import { describe, expect, it } from "vitest";
import { creatorSession, prisma, send, setupAuthHarness } from "../../test/auth-harness.js";

setupAuthHarness();

/** Palavra única por teste (só letras): o banco de teste guarda dados de execuções antigas. */
function token(): string {
  return Array.from({ length: 9 }, () => String.fromCharCode(97 + randomInt(26))).join("");
}

type Options = {
  publicName: string;
  bio?: string;
  categories?: string[];
  status?: "ONBOARDING" | "ACTIVE" | "SUSPENDED";
  kyc?: boolean;
  userStatus?: "ACTIVE" | "SUSPENDED";
};

async function creator(options: Options) {
  const session = await creatorSession();
  const categories = await prisma.category.findMany({
    where: { slug: { in: options.categories ?? [] } },
  });
  await prisma.creatorProfile.update({
    where: { id: session.creatorId },
    data: {
      publicName: options.publicName,
      bio: options.bio ?? null,
      status: options.status ?? "ACTIVE",
      kycApprovedAt: options.kyc === false ? null : new Date(),
      categories: { create: categories.map((category) => ({ categoryId: category.id })) },
    },
  });
  if (options.userStatus) {
    await prisma.user.update({
      where: { id: session.userId },
      data: { status: options.userStatus },
    });
  }
  return session.handle;
}

async function search(query: Record<string, string>) {
  const res = await send({
    method: "GET",
    url: `/v1/creators?${new URLSearchParams(query).toString()}`,
  });
  expect(res.statusCode).toBe(200);
  return res.json() as {
    creators: { handle: string; publicName: string; bioExcerpt: string | null }[];
    hasMore: boolean;
    sort: string;
  };
}

const handles = (result: Awaited<ReturnType<typeof search>>) =>
  result.creators.map((card) => card.handle);

describe("descoberta de criadores", () => {
  it("só aparece quem está ativo, verificado e com a conta ativa", async () => {
    const word = token();
    const visible = await creator({ publicName: "Visível", bio: `Aulas de ${word}` });
    const onboarding = await creator({
      publicName: "Em configuração",
      bio: word,
      status: "ONBOARDING",
    });
    const noKyc = await creator({ publicName: "Sem verificação", bio: word, kyc: false });
    const suspended = await creator({ publicName: "Suspenso", bio: word, status: "SUSPENDED" });
    const userSuspended = await creator({
      publicName: "Conta suspensa",
      bio: word,
      userStatus: "SUSPENDED",
    });

    const found = handles(await search({ q: word }));
    expect(found).toEqual([visible]);
    for (const hidden of [onboarding, noKyc, suspended, userSuspended]) {
      expect(found).not.toContain(hidden);
    }
  });

  it("ignora acentos e maiúsculas, encontra pelo @handle e tolera erro de digitação", async () => {
    const word = token();
    const handle = await creator({ publicName: `Oficina de Cerâmica ${word}` });
    expect(handles(await search({ q: `CERAMICA ${word}` }))).toContain(handle);
    expect(handles(await search({ q: `@${handle}` }))).toContain(handle);

    const typo = await creator({ publicName: `Bernardete ${word}` });
    expect(handles(await search({ q: `bernadete ${word}` }))).toContain(typo);
  });

  it("filtra por categoria e busca pelo nome da categoria", async () => {
    const word = token();
    const music = await creator({ publicName: `Banda ${word}`, categories: ["musica"] });
    const cooking = await creator({ publicName: `Cozinha ${word}`, categories: ["culinaria"] });

    const filtered = handles(await search({ q: word, category: "musica" }));
    expect(filtered).toContain(music);
    expect(filtered).not.toContain(cooking);

    // Sem texto: lista a categoria, mais novos primeiro.
    const listed = await search({ category: "culinaria" });
    expect(listed.sort).toBe("newest");
    expect(handles(listed)[0]).toBe(cooking);

    // "música" encontra quem está na categoria, mesmo sem a palavra no nome ou na bio.
    const byCategory = await search({ q: "música", sort: "newest" });
    expect(handles(byCategory)).toContain(music);
  });

  it("cartão traz só dados públicos, com a bio resumida", async () => {
    const word = token();
    await creator({ publicName: `Longa ${word}`, bio: `${word} ${"texto ".repeat(80)}` });
    const [card] = (await search({ q: word })).creators;
    expect(Object.keys(card ?? {}).sort()).toEqual(
      ["avatarUrl", "bioExcerpt", "categories", "handle", "publicName"].sort(),
    );
    expect(card?.bioExcerpt?.length).toBeLessThanOrEqual(160);
    expect(card?.bioExcerpt?.endsWith("…")).toBe(true);
  });

  it("valida os parâmetros", async () => {
    const bad = [
      { q: "x".repeat(101) },
      { page: "0" },
      { page: "51" },
      { category: "Não Existe!" },
      { sort: "subscribers" },
    ];
    for (const query of bad) {
      const res = await send({
        method: "GET",
        url: `/v1/creators?${new URLSearchParams(query).toString()}`,
      });
      expect(res.statusCode, JSON.stringify(query)).toBe(400);
    }
    // Só palavras vazias (ex.: "de") não quebram a busca.
    expect((await search({ q: "de" })).creators).toBeInstanceOf(Array);
  });

  it("categoria pública e sitemap só com perfis encontráveis", async () => {
    const category = await send({ method: "GET", url: "/v1/categories/musica" });
    expect(category.json()).toEqual({ slug: "musica", name: "Música" });
    expect((await send({ method: "GET", url: "/v1/categories/nao-existe" })).statusCode).toBe(404);

    const visible = await creator({ publicName: "No sitemap" });
    const hidden = await creator({ publicName: "Fora do sitemap", status: "ONBOARDING" });
    const res = await send({ method: "GET", url: "/v1/sitemap" });
    expect(res.headers["cache-control"]).toBe("public, max-age=60");
    const body = res.json() as { creators: { handle: string }[]; categories: { slug: string }[] };
    const sitemapHandles = body.creators.map((entry) => entry.handle);
    expect(sitemapHandles).toContain(visible);
    expect(sitemapHandles).not.toContain(hidden);
    expect(body.categories.map((entry) => entry.slug)).toContain("musica");
  });
});
