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

/** Envia uma imagem e roda o processamento; devolve o id já pronto (READY). */
export async function readyImage(
  session: Session,
  purpose: "AVATAR" | "COVER" | "POST" | "POST_PREVIEW",
  options: { process?: boolean } = {},
): Promise<string> {
  const file = await pngBuffer();
  const res = await send({
    method: "POST",
    url: "/v1/media/uploads",
    headers: authed(session.token, session.csrf),
    payload: { purpose, mimeType: "image/png", sizeBytes: file.length },
  });
  const { assetId, upload } = res.json();
  await send({
    method: "PUT",
    url: apiPath(upload.url),
    headers: { "content-type": "image/png", origin: "http://localhost:3000" },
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
