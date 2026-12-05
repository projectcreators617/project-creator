/**
 * Jobs de mídia, executados pelo worker:
 * - processar: hash, varredura de CSAM, variantes sem metadados, READY (§7.2, §15.1);
 * - limpar: envios abandonados em PENDING_UPLOAD (§7.2).
 * Ambos idempotentes: rodar de novo não muda o resultado.
 */
import type { Prisma, PrismaClient } from "@pc/db";
import { z } from "zod";
import type { CsamScanProvider } from "../../providers/csam/csam-scan-provider.js";
import type { StorageProvider } from "../../providers/storage/index.js";
import { recordAudit } from "../audit/audit.service.js";
import { InvalidImageError, processImage } from "./image-processing.js";
import { getMediaLimits, removeObjects } from "./media.service.js";

export interface MediaJobDeps {
  prisma: PrismaClient;
  storage: StorageProvider;
  csam: CsamScanProvider;
}

export const mediaProcessJobSchema = z.object({ assetId: z.uuid() });

export type MediaProcessOutcome = "READY" | "REJECTED" | "QUARANTINED" | "SKIPPED";

export async function processMediaJob(
  deps: MediaJobDeps,
  rawData: unknown,
): Promise<MediaProcessOutcome> {
  const { assetId } = mediaProcessJobSchema.parse(rawData);
  const { prisma, storage, csam } = deps;
  const asset = await prisma.mediaAsset.findUnique({ where: { id: assetId } });
  if (!asset || asset.status !== "PROCESSING") return "SKIPPED";

  const sha256 = await storage.sha256(asset.bucket, asset.storageKey);
  const scan = await csam.scan({ sha256, mimeType: asset.mimeType });
  if (scan.match) {
    // Bloqueio imediato e preservação (§15.1): o arquivo NÃO é apagado, a mídia sai do ar
    // e o registro fica na auditoria para a equipe (fila de moderação na Fase 4).
    await prisma.$transaction(async (tx) => {
      await tx.mediaAsset.update({
        where: { id: asset.id },
        data: { status: "QUARANTINED", statusReason: "csam_hash_match", sha256 },
      });
      await recordAudit(tx, {
        action: "media.quarantined",
        actorType: "SYSTEM",
        resourceType: "MediaAsset",
        resourceId: asset.id,
        after: { provider: csam.name, reference: scan.reference, ownerId: asset.ownerId },
      });
    });
    return "QUARANTINED";
  }

  if (asset.kind === "VIDEO") {
    // Sem transcodificação no MVP (D64): o original é entregue como foi enviado.
    await markReady(prisma, asset.id, { sha256, variants: {} });
    return "READY";
  }

  let processed;
  try {
    processed = await processImage(await storage.read(asset.bucket, asset.storageKey));
  } catch (error) {
    if (!(error instanceof InvalidImageError)) throw error;
    await storage.delete(asset.bucket, asset.storageKey);
    await prisma.mediaAsset.update({
      where: { id: asset.id },
      data: { status: "REJECTED", statusReason: "invalid_image", sha256 },
    });
    return "REJECTED";
  }

  const folder = asset.storageKey.replace(/^originals\//, "variants/").replace(/\.[a-z0-9]+$/, "");
  const variants: Record<string, { key: string; width: number; height: number }> = {};
  for (const variant of processed.variants) {
    const key = `${folder}/${variant.name}.webp`;
    await storage.write(asset.bucket, key, variant.data, "image/webp");
    variants[variant.name] = { key, width: variant.width, height: variant.height };
  }
  await markReady(prisma, asset.id, {
    sha256,
    variants,
    width: processed.width,
    height: processed.height,
  });
  // O original enviado pode ter EXIF/GPS: depois das variantes, ele é apagado.
  await storage.delete(asset.bucket, asset.storageKey);
  return "READY";
}

async function markReady(
  prisma: PrismaClient,
  assetId: string,
  data: { sha256: string; variants: Prisma.InputJsonValue; width?: number; height?: number },
): Promise<void> {
  await prisma.mediaAsset.updateMany({
    where: { id: assetId, status: "PROCESSING" },
    data: { ...data, status: "READY", processedAt: new Date() },
  });
}

/** Apaga envios que nunca terminaram. Devolve quantos foram limpos. */
export async function cleanupAbandonedUploads(
  deps: Pick<MediaJobDeps, "prisma" | "storage">,
  now = new Date(),
): Promise<number> {
  const { prisma, storage } = deps;
  const limits = await getMediaLimits(prisma);
  const cutoff = new Date(now.getTime() - limits.pendingUploadMaxHours * 3_600_000);
  const stale = await prisma.mediaAsset.findMany({
    where: { status: "PENDING_UPLOAD", createdAt: { lt: cutoff } },
    take: 500,
  });
  for (const asset of stale) {
    await removeObjects(storage, asset);
    await prisma.mediaAsset.updateMany({
      where: { id: asset.id, status: "PENDING_UPLOAD" },
      data: { status: "DELETED", deletedAt: now, statusReason: "abandoned_upload" },
    });
  }
  return stale.length;
}
