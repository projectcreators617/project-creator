import sharp from "sharp";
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
import { SandboxCsamScanProvider } from "../../providers/csam/csam-scan-provider.js";
import { processMediaJob } from "../media/media.job.js";

setupAuthHarness();

type Session = { token: string; csrf: string };

function patchProfile(session: Session, payload: Record<string, unknown>) {
  return send({
    method: "PATCH",
    url: "/v1/me/creator/profile",
    headers: authed(session.token, session.csrf),
    payload,
  });
}

/** Envia e processa uma imagem do criador; devolve o id pronto para usar. */
async function readyImage(session: Session, purpose: "AVATAR" | "COVER" | "POST") {
  const file = await sharp({
    create: { width: 40, height: 40, channels: 3, background: "#0f766e" },
  })
    .png()
    .toBuffer();
  const res = await send({
    method: "POST",
    url: "/v1/media/uploads",
    headers: authed(session.token, session.csrf),
    payload: { purpose, mimeType: "image/png", sizeBytes: file.length },
  });
  const { assetId, upload } = res.json();
  await send({
    method: "PUT",
    url: upload.url.replace(/^\/api/, ""),
    headers: { "content-type": "image/png", origin: "http://localhost:3000" },
    payload: file,
  });
  await send({
    method: "POST",
    url: `/v1/media/${assetId}/complete`,
    headers: authed(session.token, session.csrf),
  });
  await processMediaJob(
    { prisma, storage, csam: new SandboxCsamScanProvider() },
    { assetId: assetId as string },
  );
  return assetId as string;
}

describe("perfil do próprio criador", () => {
  it("quem não é criador não tem perfil", async () => {
    const user = await verifiedSession();
    const res = await send({
      method: "GET",
      url: "/v1/me/creator/profile",
      headers: authed(user.token),
    });
    expect(res.statusCode).toBe(403);
  });

  it("edita nome, bio, links, categorias e privacidade, com auditoria", async () => {
    const creator = await creatorSession();
    const res = await patchProfile(creator, {
      publicName: "  Ana Violão  ",
      bio: "Aulas de violão toda semana.",
      links: [{ label: "Site", url: "https://exemplo.com" }],
      categorySlugs: ["musica", "educacao-e-cursos"],
      showSubscriberCount: true,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      handle: creator.handle,
      publicName: "Ana Violão",
      bio: "Aulas de violão toda semana.",
      categorySlugs: ["musica", "educacao-e-cursos"],
      showSubscriberCount: true,
      status: "ONBOARDING",
      kycApproved: false,
      avatar: null,
    });

    // Só o que foi enviado muda; bio vazia tira a bio.
    const again = await patchProfile(creator, { bio: "  ", categorySlugs: ["musica"] });
    expect(again.json()).toMatchObject({ publicName: "Ana Violão", bio: null });
    expect(again.json().categorySlugs).toEqual(["musica"]);

    const audit = await prisma.auditLog.findFirst({
      where: { action: "creator.profile.updated", resourceId: creator.creatorId },
    });
    expect(audit?.actorUserId).toBe(creator.userId);
  });

  it("recusa link sem https, categoria inexistente e sem CSRF", async () => {
    const creator = await creatorSession();
    const badLink = await patchProfile(creator, {
      links: [{ label: "x", url: "javascript:alert(1)" }],
    });
    expect(badLink.statusCode).toBe(400);
    const badCategory = await patchProfile(creator, { categorySlugs: ["nao-existe"] });
    expect(badCategory.statusCode).toBe(400);
    const noCsrf = await send({
      method: "PATCH",
      url: "/v1/me/creator/profile",
      headers: authed(creator.token),
      payload: { publicName: "Outro" },
    });
    expect(noCsrf.statusCode).toBe(403);
  });

  it("avatar: só imagem própria, pronta e do tipo certo; trocar apaga a anterior", async () => {
    const creator = await creatorSession();
    const other = await creatorSession();
    const othersAvatar = await readyImage(other, "AVATAR");
    const postImage = await readyImage(creator, "POST");

    expect((await patchProfile(creator, { avatarId: othersAvatar })).statusCode).toBe(400);
    expect((await patchProfile(creator, { avatarId: postImage })).statusCode).toBe(400);

    const first = await readyImage(creator, "AVATAR");
    const set = await patchProfile(creator, { avatarId: first });
    expect(set.statusCode).toBe(200);
    expect(set.json().avatar.url).toMatch(/^\/api\/v1\/storage\/public\/variants\//);

    const second = await readyImage(creator, "AVATAR");
    await patchProfile(creator, { avatarId: second });
    const old = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: first } });
    expect(old.status).toBe("DELETED");
    for (const variant of Object.values(old.variants as Record<string, { key: string }>)) {
      expect(await storage.stat("PUBLIC", variant.key)).toBeNull();
    }

    const removed = await patchProfile(creator, { avatarId: null });
    expect(removed.json().avatar).toBeNull();
  });

  it("criador suspenso não edita", async () => {
    const creator = await creatorSession();
    await prisma.creatorProfile.update({
      where: { id: creator.creatorId },
      data: { status: "SUSPENDED" },
    });
    expect((await patchProfile(creator, { publicName: "Novo" })).statusCode).toBe(403);
  });
});

describe("página pública do criador", () => {
  it("mostra só dados públicos, sem sessão, e ignora maiúsculas no @", async () => {
    const creator = await creatorSession();
    await patchProfile(creator, {
      bio: "Bio pública",
      categorySlugs: ["musica"],
      avatarId: await readyImage(creator, "AVATAR"),
    });
    const res = await send({ method: "GET", url: `/v1/creators/${creator.handle.toUpperCase()}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      handle: creator.handle,
      bio: "Bio pública",
      categories: [{ slug: "musica", name: "Música" }],
      onboarding: true,
      coverUrl: null,
    });
    expect(body.avatarUrl).toMatch(/^\/api\/v1\/storage\/public\//);
    // Nada de dados internos ou pessoais.
    const raw = JSON.stringify(body);
    expect(raw).not.toContain(creator.userId);
    expect(raw).not.toContain("@exemplo");
    expect(Object.keys(body).sort()).toEqual(
      [
        "avatarUrl",
        "bio",
        "categories",
        "coverUrl",
        "handle",
        "links",
        "onboarding",
        "publicName",
      ].sort(),
    );
  });

  it("@ inexistente, inválido, suspenso ou de conta banida responde 404", async () => {
    expect((await send({ method: "GET", url: "/v1/creators/nao_existe_xyz" })).statusCode).toBe(
      404,
    );
    expect((await send({ method: "GET", url: "/v1/creators/a%20b" })).statusCode).toBe(404);

    const suspended = await creatorSession();
    await prisma.creatorProfile.update({
      where: { id: suspended.creatorId },
      data: { status: "SUSPENDED" },
    });
    expect(
      (await send({ method: "GET", url: `/v1/creators/${suspended.handle}` })).statusCode,
    ).toBe(404);

    const banned = await creatorSession();
    await prisma.user.update({ where: { id: banned.userId }, data: { status: "BANNED" } });
    expect((await send({ method: "GET", url: `/v1/creators/${banned.handle}` })).statusCode).toBe(
      404,
    );
  });
});
