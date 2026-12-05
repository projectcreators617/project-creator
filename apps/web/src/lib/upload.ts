"use client";

/**
 * Envio de mídia em três passos (docs/adr/0016): pedir a URL de envio à API, mandar o
 * arquivo direto para ela (com progresso) e avisar a API que terminou. Depois, espera o
 * processamento (variantes sem metadados) até a mídia ficar pronta.
 */
import type { MediaAsset, MediaPurpose, UploadResponse } from "@pc/contracts";
import { UploadFailure, type UploadController } from "@/components/ds/data";
import { api, ApiError, errorMessage } from "@/lib/api";
import { MESSAGES } from "@/messages/pt-BR";

const POLL_INTERVAL_MS = 1000;
const POLL_TIMEOUT_MS = 120_000;

/** PUT com progresso: fetch ainda não informa o andamento do envio. */
function putFile(
  upload: UploadResponse["upload"],
  file: File,
  controller: UploadController,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(upload.method, upload.url);
    for (const [name, value] of Object.entries(upload.headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) controller.onProgress(event.loaded / event.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Envio recusado (${xhr.status}).`));
    xhr.onerror = () => reject(new Error("Falha de rede no envio."));
    xhr.onabort = () => reject(new DOMException("Envio cancelado.", "AbortError"));
    controller.signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("Envio cancelado.", "AbortError"));
      },
      { once: true },
    );
  });
}

/** Mídia recusada ou bloqueada vira erro com a mensagem da API para quem enviou. */
function settled(asset: MediaAsset): MediaAsset | null {
  if (asset.status === "READY") return asset;
  if (asset.status === "REJECTED" || asset.status === "QUARANTINED") {
    throw new UploadFailure(asset.statusMessage ?? MESSAGES.ds.uploader.failed);
  }
  return null;
}

export async function uploadMedia(
  file: File,
  purpose: MediaPurpose,
  controller: UploadController,
): Promise<MediaAsset> {
  let request: UploadResponse;
  try {
    request = await api<UploadResponse>("/media/uploads", {
      body: { purpose, mimeType: file.type, sizeBytes: file.size },
    });
  } catch (error) {
    // Recusa da API (tamanho, formato, cota): a mensagem explica o que fazer.
    if (error instanceof ApiError) {
      throw new UploadFailure(Object.values(error.fieldErrors)[0] ?? errorMessage(error));
    }
    throw error;
  }
  await putFile(request.upload, file, controller);
  let asset = await api<MediaAsset>(`/media/${request.assetId}/complete`, { method: "POST" });

  const deadline = Date.now() + POLL_TIMEOUT_MS;
  for (;;) {
    const ready = settled(asset);
    if (ready) return ready;
    if (Date.now() > deadline) throw new UploadFailure(MESSAGES.ds.uploader.slow);
    await wait(POLL_INTERVAL_MS, controller.signal);
    asset = await api<MediaAsset>(`/media/${request.assetId}`);
  }
}
