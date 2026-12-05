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
import { cleanupAbandonedUploads, processMediaJob } from "./media.job.js";

setupAuthHarness();

const cleanCsam = new SandboxCsamScanProvider();

/** URL vista pelo navegador (/api/v1/...) → rota da API (/v1/...). */
function apiPath(url: string): string {
  return url.replace(/^\/api/, "");
}

async function png(width = 64, height = 48): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: "#b45309" } })
    .png()
    .toBuffer();
}

type Session = { token: string; csrf: string };

async function requestUpload(session: Session, body: Record<string, unknown>) {
  return send({
    method: "POST",
    url: "/v1/media/uploads",
    headers: authed(session.token, session.csrf),
    payload: body,
  });
}

async function put(url: string, data: Buffer, contentType: string) {
  return send({
    method: "PUT",
    url: apiPath(url),
    headers: { "content-type": contentType, origin: "http://localhost:3000" },
    payload: data,
  });
}

async function complete(session: Session, assetId: string) {
  return send({
    method: "POST",
    url: `/v1/media/${assetId}/complete`,
    headers: authed(session.token, session.csrf),
  });
}

/** Pede, envia e conclui; devolve o id. */
async function uploadImage(session: Session, purpose = "POST", data?: Buffer) {
  const file = data ?? (await png());
  const res = await requestUpload(session, {
    purpose,
    mimeType: "image/png",
    sizeBytes: file.length,
  });
  expect(res.statusCode).toBe(201);
  const { assetId, upload } = res.json();
  expect((await put(upload.url, file, "image/png")).statusCode).toBe(200);
  const done = await complete(session, assetId);
  expect(done.statusCode).toBe(200);
  return { assetId: assetId as string, status: done.json().status as string };
}

describe("pedido de envio", () => {
  it("só criador pede envio", async () => {
    const user = await verifiedSession();
    const res = await requestUpload(user, {
      purpose: "POST",
      mimeType: "image/png",
      sizeBytes: 100,
    });
    expect(res.statusCode).toBe(403);
  });

  it("recusa formato fora da lista, vídeo como avatar e arquivo acima do limite", async () => {
    const creator = await creatorSession();
    const gif = await requestUpload(creator, {
      purpose: "POST",
      mimeType: "image/gif",
      sizeBytes: 100,
    });
    expect(gif.statusCode).toBe(400);
    const videoAvatar = await requestUpload(creator, {
      purpose: "AVATAR",
      mimeType: "video/mp4",
      sizeBytes: 100,
    });
    expect(videoAvatar.statusCode).toBe(400);
    const huge = await requestUpload(creator, {
      purpose: "POST",
      mimeType: "image/png",
      sizeBytes: 21 * 1024 * 1024,
    });
    expect(huge.statusCode).toBe(400);
    expect(huge.json().errors[0].field).toBe("body.sizeBytes");
  });
});

describe("envio e processamento", () => {
  it("imagem de post: privada, processada sem metadados, entregue por URL assinada", async () => {
    const creator = await creatorSession();
    const { assetId, status } = await uploadImage(creator);
    expect(status).toBe("PROCESSING");

    expect(await processMediaJob({ prisma, storage, csam: cleanCsam }, { assetId })).toBe("READY");
    // Rodar de novo não muda nada (idempotente).
    expect(await processMediaJob({ prisma, storage, csam: cleanCsam }, { assetId })).toBe(
      "SKIPPED",
    );
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } });
    expect(asset).toMatchObject({ status: "READY", bucket: "PRIVATE", width: 64, height: 48 });
    // O original (que poderia ter GPS) foi apagado.
    expect(await storage.stat("PRIVATE", asset.storageKey)).toBeNull();

    const urlRes = await send({
      method: "GET",
      url: `/v1/media/${assetId}/url?variant=thumb`,
      headers: authed(creator.token),
    });
    expect(urlRes.statusCode).toBe(200);
    const { url, expiresAt } = urlRes.json();
    expect(url).toMatch(/^\/api\/v1\/storage\/local\//);
    expect(new Date(expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(300_000);

    const file = await send({ method: "GET", url: apiPath(url) });
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-type"]).toBe("image/webp");
    expect(file.headers["cache-control"]).toMatch(/^private/);

    // Outra pessoa não vê nem descobre que existe.
    const other = await creatorSession();
    const denied = await send({
      method: "GET",
      url: `/v1/media/${assetId}/url`,
      headers: authed(other.token),
    });
    expect(denied.statusCode).toBe(404);
  });

  it("avatar vai para o bucket público, com endereço estável e cache longo", async () => {
    const creator = await creatorSession();
    const { assetId } = await uploadImage(creator, "AVATAR");
    await processMediaJob({ prisma, storage, csam: cleanCsam }, { assetId });
    const urlRes = await send({
      method: "GET",
      url: `/v1/media/${assetId}/url?variant=medium`,
      headers: authed(creator.token),
    });
    const { url, expiresAt } = urlRes.json();
    expect(expiresAt).toBeNull();
    expect(url).toMatch(/^\/api\/v1\/storage\/public\/variants\//);
    const file = await send({ method: "GET", url: apiPath(url) });
    expect(file.statusCode).toBe(200);
    expect(file.headers["cache-control"]).toContain("immutable");
  });

  it("arquivo que não é do tipo declarado é recusado e apagado", async () => {
    const creator = await creatorSession();
    const fake = Buffer.from("<html><script>alert(1)</script></html>");
    const res = await requestUpload(creator, {
      purpose: "POST",
      mimeType: "image/png",
      sizeBytes: fake.length,
    });
    const { assetId, upload } = res.json();
    await put(upload.url, fake, "image/png");
    const done = await complete(creator, assetId);
    expect(done.json()).toMatchObject({ status: "REJECTED" });
    expect(done.json().statusMessage).toMatch(/não corresponde/);
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } });
    expect(await storage.stat("PRIVATE", asset.storageKey)).toBeNull();
  });

  it("URL de envio não aceita mais bytes que o declarado nem outro tipo", async () => {
    const creator = await creatorSession();
    const res = await requestUpload(creator, {
      purpose: "POST",
      mimeType: "image/png",
      sizeBytes: 10,
    });
    const { upload } = res.json();
    expect((await put(upload.url, await png(), "image/png")).statusCode).toBe(413);
    expect((await put(upload.url, Buffer.alloc(5), "image/jpeg")).statusCode).toBe(403);
    expect(
      (await put(upload.url.replace(/.$/, "x"), Buffer.alloc(5), "image/png")).statusCode,
    ).toBe(403);
  });

  it("concluir sem ter enviado responde conflito", async () => {
    const creator = await creatorSession();
    const res = await requestUpload(creator, {
      purpose: "POST",
      mimeType: "image/png",
      sizeBytes: 100,
    });
    expect((await complete(creator, res.json().assetId)).statusCode).toBe(409);
  });
});

describe("varredura por hash (CSAM)", () => {
  it("correspondência: quarentena, arquivo preservado, auditoria e sem apagar", async () => {
    const creator = await creatorSession();
    const file = await png(33, 33);
    const { assetId } = await uploadImage(creator, "POST", file);
    const { createHash } = await import("node:crypto");
    const hash = createHash("sha256").update(file).digest("hex");
    const csam = new SandboxCsamScanProvider(new Set([hash]));

    expect(await processMediaJob({ prisma, storage, csam }, { assetId })).toBe("QUARANTINED");
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } });
    expect(asset.status).toBe("QUARANTINED");
    expect(await storage.stat("PRIVATE", asset.storageKey)).not.toBeNull();
    const audit = await prisma.auditLog.findFirst({
      where: { action: "media.quarantined", resourceId: assetId },
    });
    expect(audit?.actorType).toBe("SYSTEM");

    const del = await send({
      method: "DELETE",
      url: `/v1/media/${assetId}`,
      headers: authed(creator.token, creator.csrf),
    });
    expect(del.statusCode).toBe(403);
    const url = await send({
      method: "GET",
      url: `/v1/media/${assetId}/url`,
      headers: authed(creator.token),
    });
    expect(url.statusCode).toBe(409);
  });
});

describe("limpeza de envios abandonados", () => {
  it("apaga só os pendentes mais antigos que o prazo", async () => {
    const creator = await creatorSession();
    const old = await requestUpload(creator, {
      purpose: "POST",
      mimeType: "image/png",
      sizeBytes: 100,
    });
    const fresh = await requestUpload(creator, {
      purpose: "POST",
      mimeType: "image/png",
      sizeBytes: 100,
    });
    await prisma.mediaAsset.update({
      where: { id: old.json().assetId },
      data: { createdAt: new Date(Date.now() - 48 * 3_600_000) },
    });
    await cleanupAbandonedUploads({ prisma, storage });
    const [a, b] = await Promise.all([
      prisma.mediaAsset.findUniqueOrThrow({ where: { id: old.json().assetId } }),
      prisma.mediaAsset.findUniqueOrThrow({ where: { id: fresh.json().assetId } }),
    ]);
    expect(a.status).toBe("DELETED");
    expect(b.status).toBe("PENDING_UPLOAD");
  });
});
