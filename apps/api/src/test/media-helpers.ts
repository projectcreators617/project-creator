/** Envio de mídia de ponta a ponta nos testes de integração (pedido, PUT, conclusão, job). */
import sharp from "sharp";
import { SandboxCsamScanProvider } from "../providers/csam/csam-scan-provider.js";
import { processMediaJob } from "../modules/media/media.job.js";
import { authed, prisma, send, storage } from "./auth-harness.js";

type Session = { token: string; csrf: string };

export async function pngBuffer(color = "#0f766e", size = 40): Promise<Buffer> {
  return sharp({ create: { width: size, height: size, channels: 3, background: color } })
    .png()
    .toBuffer();
}

/** URL vista pelo navegador (/api/v1/...) → rota da API (/v1/...). */
export function apiPath(url: string): string {
  return url.replace(/^\/api/, "");
}

/** Envia um arquivo e, se pedido, roda o processamento; devolve o id do arquivo. */
async function uploadReady(
  session: Session,
  purpose: "AVATAR" | "COVER" | "POST" | "POST_PREVIEW",
  file: Buffer,
  mimeType: string,
  options: { process?: boolean },
): Promise<string> {
  const res = await send({
    method: "POST",
    url: "/v1/media/uploads",
    headers: authed(session.token, session.csrf),
    payload: { purpose, mimeType, sizeBytes: file.length },
  });
  const { assetId, upload } = res.json();
  await send({
    method: "PUT",
    url: apiPath(upload.url),
    headers: { "content-type": mimeType, origin: "http://localhost:3000" },
    payload: file,
  });
  await send({
    method: "POST",
    url: `/v1/media/${assetId}/complete`,
    headers: authed(session.token, session.csrf),
  });
  if (options.process !== false) {
    await processMediaJob(
      { prisma, storage, csam: new SandboxCsamScanProvider() },
      { assetId: assetId as string },
    );
  }
  return assetId as string;
}

/** Envia uma imagem e roda o processamento; devolve o id já pronto (READY). */
export async function readyImage(
  session: Session,
  purpose: "AVATAR" | "COVER" | "POST" | "POST_PREVIEW",
  options: { process?: boolean } = {},
): Promise<string> {
  return uploadReady(session, purpose, await pngBuffer(), "image/png", options);
}

/**
 * Envia um vídeo de post (só o cabeçalho MP4, que basta para a conferência de tipo; vídeo
 * não é transcodificado, D64) e roda o processamento.
 */
export async function readyVideo(
  session: Session,
  options: { process?: boolean } = {},
): Promise<string> {
  const file = Buffer.concat([
    Buffer.from([0, 0, 0, 0x20]),
    Buffer.from("ftypisom", "latin1"),
    Buffer.alloc(24),
  ]);
  return uploadReady(session, "POST", file, "video/mp4", options);
}
