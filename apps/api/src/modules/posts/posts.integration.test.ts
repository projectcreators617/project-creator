import { describe, expect, it } from "vitest";
import {
  authed,
  creatorSession,
  prisma,
  send,
  setupAuthHarness,
  storage,
  verifiedSession,
} from "../../test/auth-harness.js";
import { apiPath, readyImage, readyVideo } from "../../test/media-helpers.js";
import { publishDuePosts } from "./posts.service.js";

setupAuthHarness();

type Session = { token: string; csrf: string };
type Creator = Awaited<ReturnType<typeof creatorSession>>;

function draft(overrides: Record<string, unknown> = {}) {
  return {
    title: "Primeiro post",
    body: "Olá, **pessoal**!",
    visibility: "PUBLIC",
    rating: "GENERAL",
    previewTitle: null,
    previewText: null,
    previewImageId: null,
    mediaIds: [],
    ...overrides,
  };
}

async function createDraft(session: Session, overrides: Record<string, unknown> = {}) {
  const res = await send({
    method: "POST",
    url: "/v1/me/posts",
    headers: authed(session.token, session.csrf),
    payload: draft(overrides),
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string; status: string; bodyHtml: string };
}

function publish(session: Session, id: string, scheduledAt: string | null = null) {
  return send({
    method: "POST",
    url: `/v1/me/posts/${id}/publish`,
    headers: authed(session.token, session.csrf),
    payload: { scheduledAt },
  });
}

async function acceptPolicy(session: Session) {
  const status = await send({
    method: "GET",
    url: "/v1/me/content-policy",
    headers: authed(session.token),
  });
  const res = await send({
    method: "POST",
    url: "/v1/me/content-policy/accept",
    headers: authed(session.token, session.csrf),
    payload: { version: status.json().version },
  });
  expect(res.json()).toMatchObject({ accepted: true });
}

/** Criador pronto para publicar: Política aceita e, se pedido, identidade verificada. */
async function readyCreator(options: { kyc?: boolean } = {}): Promise<Creator> {
  const creator = await creatorSession();
  await acceptPolicy(creator);
  if (options.kyc) {
    await prisma.creatorProfile.update({
      where: { id: creator.creatorId },
      data: { kycApprovedAt: new Date() },
    });
  }
  return creator;
}

const visitorGet = (url: string) => send({ method: "GET", url });

describe("rascunho e regras de publicação", () => {
  it("só criador escreve; post de outro criador responde 404", async () => {
    const user = await verifiedSession();
    const denied = await send({
      method: "POST",
      url: "/v1/me/posts",
      headers: authed(user.token, user.csrf),
      payload: draft(),
    });
    expect(denied.statusCode).toBe(403);

    const creator = await creatorSession();
    const post = await createDraft(creator);
    expect(post.status).toBe("DRAFT");
    expect(post.bodyHtml).toBe("<p>Olá, <strong>pessoal</strong>!</p>");
    const other = await creatorSession();
    const res = await send({
      method: "GET",
      url: `/v1/me/posts/${post.id}`,
      headers: authed(other.token),
    });
    expect(res.statusCode).toBe(404);
  });

  it("texto é sanitizado e dados pessoais geram aviso", async () => {
    const creator = await creatorSession();
    const res = await send({
      method: "POST",
      url: "/v1/me/posts",
      headers: authed(creator.token, creator.csrf),
      payload: draft({ body: "<script>alert(1)</script> meu CPF 123.456.789-09" }),
    });
    const post = res.json();
    expect(post.bodyHtml).not.toContain("<script");
    expect(post.personalDataWarnings).toContain("cpf");
  });

  it("publicar exige Política de Conteúdo aceita, na versão vigente", async () => {
    const creator = await creatorSession();
    const post = await createDraft(creator);
    const res = await publish(creator, post.id);
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("content_policy_required");

    const old = await send({
      method: "POST",
      url: "/v1/me/content-policy/accept",
      headers: authed(creator.token, creator.csrf),
      payload: { version: "versao-antiga" },
    });
    expect(old.statusCode).toBe(409);

    await acceptPolicy(creator);
    const ok = await publish(creator, post.id);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ status: "PUBLISHED" });
    const consent = await prisma.consentRecord.findFirst({
      where: { userId: creator.userId, kind: "CONTENT_POLICY" },
    });
    expect(consent).not.toBeNull();
  });

  it("exclusivo exige verificação de identidade; post vazio não publica", async () => {
    const creator = await readyCreator();
    const exclusive = await createDraft(creator, { visibility: "ALL_SUBSCRIBERS" });
    const res = await publish(creator, exclusive.id);
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("kyc_required");

    const empty = await createDraft(creator, { body: "  " });
    expect((await publish(creator, empty.id)).statusCode).toBe(409);
  });

  it("mídia: só arquivo próprio, do tipo POST, pronto e em um único post", async () => {
    const creator = await readyCreator();
    const other = await creatorSession();
    const othersImage = await readyImage(other, "POST");
    const avatar = await readyImage(creator, "AVATAR");
    for (const mediaIds of [[othersImage], [avatar]]) {
      const res = await send({
        method: "POST",
        url: "/v1/me/posts",
        headers: authed(creator.token, creator.csrf),
        payload: draft({ mediaIds }),
      });
      expect(res.statusCode).toBe(400);
    }

    const pending = await readyImage(creator, "POST", { process: false });
    const withPending = await createDraft(creator, { mediaIds: [pending] });
    expect((await publish(creator, withPending.id)).statusCode).toBe(409);

    const image = await readyImage(creator, "POST");
    await createDraft(creator, { mediaIds: [image] });
    const reused = await send({
      method: "POST",
      url: "/v1/me/posts",
      headers: authed(creator.token, creator.csrf),
      payload: draft({ mediaIds: [image] }),
    });
    expect(reused.statusCode).toBe(400);
    // Arquivo de post não sai pela rota de mídia: sai pela edição do post.
    const del = await send({
      method: "DELETE",
      url: `/v1/media/${image}`,
      headers: authed(creator.token, creator.csrf),
    });
    expect(del.statusCode).toBe(409);
  });

  it("tirar uma imagem do post apaga o arquivo", async () => {
    const creator = await readyCreator();
    const image = await readyImage(creator, "POST");
    const post = await createDraft(creator, { mediaIds: [image] });
    const res = await send({
      method: "PUT",
      url: `/v1/me/posts/${post.id}`,
      headers: authed(creator.token, creator.csrf),
      payload: draft({ mediaIds: [] }),
    });
    expect(res.statusCode).toBe(200);
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: image } });
    expect(asset.status).toBe("DELETED");
  });
});

describe("capa de vídeo (D64)", () => {
  const put = (session: Session, id: string, overrides: Record<string, unknown>) =>
    send({
      method: "PUT",
      url: `/v1/me/posts/${id}`,
      headers: authed(session.token, session.csrf),
      payload: draft(overrides),
    });

  it("só imagem própria, de post, ligada a um vídeo do mesmo post e fora da lista", async () => {
    const creator = await readyCreator();
    const other = await creatorSession();
    const video = await readyVideo(creator);
    const image = await readyImage(creator, "POST");
    const cover = await readyImage(creator, "POST");
    const invalid = [
      // Capa em imagem, não em vídeo.
      { mediaIds: [image], posters: [{ mediaId: image, posterId: cover }] },
      // Vídeo fora do post.
      { mediaIds: [image], posters: [{ mediaId: video, posterId: cover }] },
      // Capa que também está na lista de mídia.
      { mediaIds: [video, cover], posters: [{ mediaId: video, posterId: cover }] },
      // Capa de outra pessoa, de outro tipo de envio ou que é um vídeo.
      {
        mediaIds: [video],
        posters: [{ mediaId: video, posterId: await readyImage(other, "POST") }],
      },
      {
        mediaIds: [video],
        posters: [{ mediaId: video, posterId: await readyImage(creator, "POST_PREVIEW") }],
      },
      { mediaIds: [video], posters: [{ mediaId: video, posterId: await readyVideo(creator) }] },
    ];
    for (const overrides of invalid) {
      const res = await send({
        method: "POST",
        url: "/v1/me/posts",
        headers: authed(creator.token, creator.csrf),
        payload: draft(overrides),
      });
      expect(res.statusCode).toBe(400);
    }

    const post = await createDraft(creator, {
      mediaIds: [video],
      posters: [{ mediaId: video, posterId: cover }],
    });
    const own = await send({
      method: "GET",
      url: `/v1/me/posts/${post.id}`,
      headers: authed(creator.token),
    });
    expect(own.json().media[0]).toMatchObject({
      id: video,
      kind: "VIDEO",
      poster: { id: cover, status: "READY" },
    });
    expect(own.json().media[0].poster.url).toMatch(/^\/api\/v1\/storage\/local\//);

    // A mesma capa não serve para outro post, e não sai pela rota de mídia.
    const video2 = await readyVideo(creator);
    const reused = await send({
      method: "POST",
      url: "/v1/me/posts",
      headers: authed(creator.token, creator.csrf),
      payload: draft({ mediaIds: [video2], posters: [{ mediaId: video2, posterId: cover }] }),
    });
    expect(reused.statusCode).toBe(400);
    const asMedia = await send({
      method: "POST",
      url: "/v1/me/posts",
      headers: authed(creator.token, creator.csrf),
      payload: draft({ mediaIds: [cover] }),
    });
    expect(asMedia.statusCode).toBe(400);
    const del = await send({
      method: "DELETE",
      url: `/v1/media/${cover}`,
      headers: authed(creator.token, creator.csrf),
    });
    expect(del.statusCode).toBe(409);
  });

  it("capa em processamento impede publicar; trocar ou excluir apaga a capa antiga", async () => {
    const creator = await readyCreator();
    const video = await readyVideo(creator);
    const pending = await readyImage(creator, "POST", { process: false });
    const post = await createDraft(creator, {
      mediaIds: [video],
      posters: [{ mediaId: video, posterId: pending }],
    });
    expect((await publish(creator, post.id)).statusCode).toBe(409);

    const cover = await readyImage(creator, "POST");
    const swapped = await put(creator, post.id, {
      mediaIds: [video],
      posters: [{ mediaId: video, posterId: cover }],
    });
    expect(swapped.statusCode).toBe(200);
    const old = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: pending } });
    expect(old.status).toBe("DELETED");
    expect((await publish(creator, post.id)).statusCode).toBe(200);

    // Sem capa: o vídeo continua, a capa sai.
    const cleared = await put(creator, post.id, { mediaIds: [video], posters: [] });
    expect(cleared.json().media[0].poster).toBeNull();
    expect((await prisma.mediaAsset.findUniqueOrThrow({ where: { id: cover } })).status).toBe(
      "DELETED",
    );

    const another = await readyImage(creator, "POST");
    await put(creator, post.id, {
      mediaIds: [video],
      posters: [{ mediaId: video, posterId: another }],
    });
    await send({
      method: "DELETE",
      url: `/v1/me/posts/${post.id}`,
      headers: authed(creator.token, creator.csrf),
    });
    expect((await prisma.mediaAsset.findUniqueOrThrow({ where: { id: another } })).status).toBe(
      "DELETED",
    );
  });

  it("a capa segue a regra de acesso do vídeo: no exclusivo bloqueado, não sai", async () => {
    const creator = await readyCreator({ kyc: true });
    const openVideo = await readyVideo(creator);
    const openCover = await readyImage(creator, "POST");
    const lockedVideo = await readyVideo(creator);
    const lockedCover = await readyImage(creator, "POST");
    const open = await createDraft(creator, {
      mediaIds: [openVideo],
      posters: [{ mediaId: openVideo, posterId: openCover }],
    });
    const locked = await createDraft(creator, {
      visibility: "ALL_SUBSCRIBERS",
      mediaIds: [lockedVideo],
      posters: [{ mediaId: lockedVideo, posterId: lockedCover }],
    });
    expect((await publish(creator, open.id)).statusCode).toBe(200);
    expect((await publish(creator, locked.id)).statusCode).toBe(200);

    const openRes = await visitorGet(`/v1/posts/${open.id}`);
    const media = openRes.json().media[0];
    expect(media).toMatchObject({ id: openVideo, kind: "VIDEO" });
    expect(media.posterUrl).toMatch(/^\/api\/v1\/storage\/local\//);
    expect((await visitorGet(apiPath(media.posterUrl))).statusCode).toBe(200);

    const lockedRes = await visitorGet(`/v1/posts/${locked.id}`);
    expect(lockedRes.json()).toMatchObject({ locked: true, media: [] });
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: lockedCover } });
    expect(lockedRes.body).not.toContain(lockedCover);
    for (const variant of Object.values(asset.variants as Record<string, { key: string }>)) {
      expect(lockedRes.body).not.toContain(variant.key);
    }
  });
});

describe("critério de saída: post público e exclusivo", () => {
  it("exclusivo fica inacessível sem permissão, inclusive por URL direta", async () => {
    const creator = await readyCreator({ kyc: true });
    const publicImage = await readyImage(creator, "POST");
    const exclusiveImage = await readyImage(creator, "POST");
    const previewImage = await readyImage(creator, "POST_PREVIEW");

    const publicPost = await createDraft(creator, {
      title: "Aberto a todos",
      body: "Conteúdo público",
      mediaIds: [publicImage],
    });
    const exclusivePost = await createDraft(creator, {
      title: "Só para assinantes",
      body: "Segredo do exclusivo",
      visibility: "ALL_SUBSCRIBERS",
      previewTitle: "Bastidores",
      previewText: "Um gostinho do que vem aí.",
      previewImageId: previewImage,
      mediaIds: [exclusiveImage],
    });
    expect((await publish(creator, publicPost.id)).statusCode).toBe(200);
    expect((await publish(creator, exclusivePost.id)).statusCode).toBe(200);

    // Visitante: lista com o público aberto e o exclusivo bloqueado.
    const list = await visitorGet(`/v1/creators/${creator.handle}/posts`);
    expect(list.statusCode).toBe(200);
    expect(list.headers["cache-control"]).toBe("private, no-store");
    const posts = list.json().posts as {
      id: string;
      locked: boolean;
      media: { id: string; url: string }[];
    }[];
    const open = posts.find((post) => post.id === publicPost.id);
    const locked = posts.find((post) => post.id === exclusivePost.id);
    expect(open).toMatchObject({ locked: false, title: "Aberto a todos" });
    expect(open?.media[0]?.url).toMatch(/^\/api\/v1\/storage\/local\//);
    expect(locked).toMatchObject({
      locked: true,
      title: null,
      bodyHtml: null,
      media: [],
      preview: { title: "Bastidores", text: "Um gostinho do que vem aí." },
    });
    // Nada do conteúdo exclusivo vaza na resposta: nem texto, nem id ou chave do arquivo.
    const exclusiveAsset = await prisma.mediaAsset.findUniqueOrThrow({
      where: { id: exclusiveImage },
    });
    const raw = list.body;
    expect(raw).not.toContain("Segredo do exclusivo");
    expect(raw).not.toContain("Só para assinantes");
    expect(raw).not.toContain(exclusiveImage);
    expect(raw).not.toContain(exclusiveAsset.storageKey);
    for (const variant of Object.values(
      exclusiveAsset.variants as Record<string, { key: string }>,
    )) {
      expect(raw).not.toContain(variant.key);
    }

    // URL direta do post e do arquivo, sem sessão e com sessão de outra pessoa.
    const single = await visitorGet(`/v1/posts/${exclusivePost.id}`);
    expect(single.json()).toMatchObject({ locked: true, bodyHtml: null, media: [] });
    const mediaUrl = `/v1/posts/${exclusivePost.id}/media/${exclusiveImage}/url?variant=full`;
    const asVisitor = await visitorGet(mediaUrl);
    expect(asVisitor.statusCode).toBe(403);
    expect(asVisitor.json().code).toBe("content_locked");
    const stranger = await verifiedSession();
    const asStranger = await send({
      method: "GET",
      url: mediaUrl,
      headers: authed(stranger.token),
    });
    expect(asStranger.statusCode).toBe(403);
    // Pela rota de mídia própria, outra pessoa nem descobre que o arquivo existe.
    const viaOwnMedia = await send({
      method: "GET",
      url: `/v1/media/${exclusiveImage}/url`,
      headers: authed(stranger.token),
    });
    expect(viaOwnMedia.statusCode).toBe(404);
    // Trocar o post da URL não libera: o arquivo não pertence ao post público.
    const swapped = await visitorGet(`/v1/posts/${publicPost.id}/media/${exclusiveImage}/url`);
    expect(swapped.statusCode).toBe(404);
    // O arquivo privado não sai pela rota pública do armazenamento.
    const fullKey = (exclusiveAsset.variants as Record<string, { key: string }>)["full"]?.key;
    expect((await visitorGet(`/v1/storage/public/${fullKey}`)).statusCode).toBe(404);

    // O criador vê tudo, e a URL assinada que recebe funciona; adulterada, não.
    const asOwner = await send({ method: "GET", url: mediaUrl, headers: authed(creator.token) });
    expect(asOwner.statusCode).toBe(200);
    const signed = asOwner.json().url as string;
    expect((await visitorGet(apiPath(signed))).statusCode).toBe(200);
    expect((await visitorGet(apiPath(signed.replace(/.$/, "x")))).statusCode).toBe(403);
    const ownerList = await send({
      method: "GET",
      url: `/v1/creators/${creator.handle}/posts`,
      headers: authed(creator.token),
    });
    const ownView = (
      ownerList.json().posts as { id: string; locked: boolean; bodyHtml: string }[]
    ).find((post) => post.id === exclusivePost.id);
    expect(ownView).toMatchObject({ locked: false, bodyHtml: "<p>Segredo do exclusivo</p>" });
  });

  it("rascunho, agendado, arquivado e excluído não aparecem para ninguém", async () => {
    const creator = await readyCreator();
    const draftPost = await createDraft(creator);
    const scheduled = await createDraft(creator);
    await publish(creator, scheduled.id, new Date(Date.now() + 3_600_000).toISOString());
    const archived = await createDraft(creator);
    await publish(creator, archived.id);
    await send({
      method: "POST",
      url: `/v1/me/posts/${archived.id}/archive`,
      headers: authed(creator.token, creator.csrf),
    });
    const deleted = await createDraft(creator);
    await publish(creator, deleted.id);
    await send({
      method: "DELETE",
      url: `/v1/me/posts/${deleted.id}`,
      headers: authed(creator.token, creator.csrf),
    });

    for (const post of [draftPost, scheduled, archived, deleted]) {
      expect((await visitorGet(`/v1/posts/${post.id}`)).statusCode).toBe(404);
    }
    const list = await visitorGet(`/v1/creators/${creator.handle}/posts`);
    expect(list.json().posts).toEqual([]);
  });

  it("criador suspenso: posts somem da leitura pública", async () => {
    const creator = await readyCreator();
    const post = await createDraft(creator);
    await publish(creator, post.id);
    await prisma.creatorProfile.update({
      where: { id: creator.creatorId },
      data: { status: "SUSPENDED" },
    });
    expect((await visitorGet(`/v1/posts/${post.id}`)).statusCode).toBe(404);
    expect((await visitorGet(`/v1/creators/${creator.handle}/posts`)).statusCode).toBe(404);
  });
});

describe("agendamento", () => {
  it("agenda no futuro, recusa o passado e o job publica na hora", async () => {
    const creator = await readyCreator();
    const post = await createDraft(creator);
    const past = await publish(creator, post.id, new Date(Date.now() - 60_000).toISOString());
    expect(past.statusCode).toBe(400);

    const when = new Date(Date.now() + 10 * 60_000);
    const scheduled = await publish(creator, post.id, when.toISOString());
    expect(scheduled.json()).toMatchObject({ status: "SCHEDULED" });

    await publishDuePosts(prisma, new Date(when.getTime() - 1000));
    expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "SCHEDULED",
    );
    await publishDuePosts(prisma, new Date(when.getTime() + 1000));
    const published = await prisma.post.findUniqueOrThrow({ where: { id: post.id } });
    expect(published.status).toBe("PUBLISHED");
    expect(published.publishedAt).not.toBeNull();
  });

  it("exclusivo agendado volta a rascunho se a verificação deixar de valer", async () => {
    const creator = await readyCreator({ kyc: true });
    const post = await createDraft(creator, { visibility: "ALL_SUBSCRIBERS" });
    const when = new Date(Date.now() + 10 * 60_000);
    await publish(creator, post.id, when.toISOString());
    await prisma.creatorProfile.update({
      where: { id: creator.creatorId },
      data: { kycApprovedAt: null },
    });
    await publishDuePosts(prisma, new Date(when.getTime() + 1000));
    const row = await prisma.post.findUniqueOrThrow({ where: { id: post.id } });
    expect(row.status).toBe("DRAFT");
    const audit = await prisma.auditLog.findFirst({
      where: { action: "post.schedule_canceled", resourceId: post.id },
    });
    expect(audit?.actorType).toBe("SYSTEM");
  });
});

describe("arquivar e excluir", () => {
  it("arquiva, desarquiva e exclui com auditoria; arquivos do post são apagados", async () => {
    const creator = await readyCreator();
    const image = await readyImage(creator, "POST");
    const post = await createDraft(creator, { mediaIds: [image] });
    await publish(creator, post.id);
    const call = (path: string) =>
      send({
        method: "POST",
        url: `/v1/me/posts/${post.id}/${path}`,
        headers: authed(creator.token, creator.csrf),
      });
    expect((await call("archive")).json().status).toBe("ARCHIVED");
    expect((await call("archive")).statusCode).toBe(409);
    expect((await call("unarchive")).json().status).toBe("PUBLISHED");

    const del = await send({
      method: "DELETE",
      url: `/v1/me/posts/${post.id}`,
      headers: authed(creator.token, creator.csrf),
    });
    expect(del.statusCode).toBe(200);
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: image } });
    expect(asset.status).toBe("DELETED");
    const thumb = (asset.variants as Record<string, { key: string }>)["thumb"]?.key ?? "";
    expect(await storage.stat("PRIVATE", thumb)).toBeNull();
    const actions = await prisma.auditLog.findMany({
      where: { resourceId: post.id },
      select: { action: true },
    });
    expect(actions.map((a) => a.action)).toEqual(
      expect.arrayContaining(["post.created", "post.published", "post.archived", "post.deleted"]),
    );
  });

  it("post removido pela moderação não pode ser editado nem excluído", async () => {
    const creator = await readyCreator();
    const post = await createDraft(creator);
    await prisma.post.update({
      where: { id: post.id },
      data: { status: "REMOVED_BY_MODERATION" },
    });
    const edit = await send({
      method: "PUT",
      url: `/v1/me/posts/${post.id}`,
      headers: authed(creator.token, creator.csrf),
      payload: draft(),
    });
    expect(edit.statusCode).toBe(409);
    const del = await send({
      method: "DELETE",
      url: `/v1/me/posts/${post.id}`,
      headers: authed(creator.token, creator.csrf),
    });
    expect(del.statusCode).toBe(409);
  });
});
