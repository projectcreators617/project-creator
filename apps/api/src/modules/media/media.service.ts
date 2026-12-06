/**
 * Mídia (§7.2, §7.3): pedido de envio com URL pré-assinada, conferência do arquivo real,
 * processamento assíncrono e entrega por URL assinada curta (privada) ou endereço estável
 * (pública). Nenhuma chave de armazenamento vem do cliente.
 */
import { randomUUID } from "node:crypto";
import {
  IMAGE_MIME_TYPES,
  MEDIA_MESSAGES,
  type MediaAsset as MediaAssetDto,
  type MediaPurpose,
  type MediaUrlResponse,
  type MediaVariant,
  type UploadRequest,
  type UploadResponse,
} from "@pc/contracts";
import type { MediaAsset, PrismaClient } from "@pc/db";
import { fromPrisma, type PgBoss } from "pg-boss";
import { z } from "zod";
import type { Config } from "../../config/env.js";
import { QUEUE } from "../../jobs/queue.js";
import {
  EXTENSIONS,
  type StorageBucketName,
  type StorageProvider,
} from "../../providers/storage/index.js";
import type { Db, RequestMeta } from "../../shared/db.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../../shared/errors.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { recordAudit } from "../audit/audit.service.js";
import { detectType, matchesDeclared, SIGNATURE_BYTES } from "./magic-bytes.js";

export interface MediaDeps {
  config: Config;
  prisma: PrismaClient;
  boss: PgBoss;
  storage: StorageProvider;
}

const mediaLimitsSchema = z.object({
  imageMaxBytes: z.number().int().positive(),
  videoMaxBytes: z.number().int().positive(),
  imagesPerPost: z.number().int().positive(),
  videosPerPost: z.number().int().min(0),
  creatorQuotaBytes: z.number().int().positive(),
  uploadUrlTtlSeconds: z.number().int().min(60).max(3600),
  readUrlTtlSeconds: z.number().int().min(30).max(3600),
  pendingUploadMaxHours: z.number().int().min(1).max(168),
});
export type MediaLimits = z.infer<typeof mediaLimitsSchema>;

/** Limites vigentes (PlatformSetting `media.limits`, criado pelo seed:base). */
export async function getMediaLimits(db: Db): Promise<MediaLimits> {
  const setting = await db.platformSetting.findUnique({ where: { key: "media.limits" } });
  if (!setting) throw new Error("Configuração media.limits ausente: rode `pnpm db:seed`.");
  return mediaLimitsSchema.parse(setting.value);
}

const IMAGE_TYPES: ReadonlySet<string> = new Set(IMAGE_MIME_TYPES);

/** Avatar, capa e prévia: bucket público. Mídia de post: sempre privado (§7.3). */
export function bucketFor(purpose: MediaPurpose): StorageBucketName {
  return purpose === "POST" ? "PRIVATE" : "PUBLIC";
}

export function formatLimit(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${Math.round(bytes / 1024 ** 3)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

/** Texto para quem enviou, a partir do motivo interno. Quarentena não revela o motivo. */
const STATUS_MESSAGES: Record<string, string> = {
  type_mismatch: MEDIA_MESSAGES.mismatch,
  invalid_image: "Não foi possível ler a imagem. Ela pode estar corrompida.",
  too_large: "O arquivo enviado é maior que o informado.",
  quarantined: "Arquivo bloqueado para análise da equipe.",
};

export function toMediaDto(asset: MediaAsset): MediaAssetDto {
  const reason =
    asset.status === "QUARANTINED"
      ? "quarantined"
      : asset.status === "REJECTED"
        ? asset.statusReason
        : null;
  return {
    id: asset.id,
    kind: asset.kind,
    purpose: asset.purpose,
    status: asset.status,
    mimeType: asset.mimeType,
    width: asset.width,
    height: asset.height,
    statusMessage: reason
      ? (STATUS_MESSAGES[reason] ?? STATUS_MESSAGES["invalid_image"] ?? null)
      : null,
    createdAt: asset.createdAt.toISOString(),
  };
}

const variantsSchema = z.record(
  z.string(),
  z.object({ key: z.string(), width: z.number(), height: z.number() }),
);

export function variantsOf(asset: Pick<MediaAsset, "variants">) {
  return variantsSchema.catch({}).parse(asset.variants);
}

async function requireActiveCreator(db: Db, userId: string) {
  const creator = await db.creatorProfile.findUnique({
    where: { userId },
    select: { id: true, status: true },
  });
  if (!creator) throw new ForbiddenError();
  if (creator.status === "SUSPENDED" || creator.status === "CLOSED") {
    throw new ForbiddenError("account_unavailable");
  }
  return creator;
}

export async function requestUpload(
  deps: MediaDeps,
  auth: AuthContext,
  input: UploadRequest,
): Promise<UploadResponse> {
  const { prisma, storage } = deps;
  await requireActiveCreator(prisma, auth.userId);
  const limits = await getMediaLimits(prisma);

  const isImage = IMAGE_TYPES.has(input.mimeType);
  if (!isImage && input.purpose !== "POST") {
    throw new ValidationError([{ field: "body.mimeType", message: MEDIA_MESSAGES.imageOnly }]);
  }
  const maxBytes = isImage ? limits.imageMaxBytes : limits.videoMaxBytes;
  if (input.sizeBytes > maxBytes) {
    throw new ValidationError([
      { field: "body.sizeBytes", message: MEDIA_MESSAGES.tooLarge(formatLimit(maxBytes)) },
    ]);
  }

  // Cota: soma do que já está guardado (ou reservado) pelo criador.
  const used = await prisma.mediaAsset.aggregate({
    where: { ownerId: auth.userId, status: { notIn: ["DELETED", "REJECTED"] } },
    _sum: { declaredBytes: true },
  });
  if (Number(used._sum.declaredBytes ?? 0n) + input.sizeBytes > limits.creatorQuotaBytes) {
    throw new ConflictError(MEDIA_MESSAGES.quotaExceeded);
  }

  const bucket = bucketFor(input.purpose);
  // Chave aleatória sem o id de quem enviou: endereços públicos (avatar, capa) não revelam
  // dados internos. O dono fica registrado só no banco.
  const key = `originals/${randomUUID()}.${EXTENSIONS[input.mimeType]}`;
  const asset = await prisma.mediaAsset.create({
    data: {
      ownerId: auth.userId,
      kind: isImage ? "IMAGE" : "VIDEO",
      purpose: input.purpose,
      mimeType: input.mimeType,
      declaredBytes: BigInt(input.sizeBytes),
      bucket,
      storageKey: key,
    },
  });
  const upload = await storage.createUploadUrl({
    bucket,
    key,
    contentType: input.mimeType,
    maxBytes: input.sizeBytes,
    expiresInSeconds: limits.uploadUrlTtlSeconds,
  });
  return {
    assetId: asset.id,
    upload: { url: upload.url, method: upload.method, headers: upload.headers },
    expiresAt: upload.expiresAt.toISOString(),
  };
}

/** Busca uma mídia do próprio usuário. Mídia de outra pessoa responde 404 (não revela que existe). */
async function ownAsset(db: Db, auth: AuthContext, assetId: string): Promise<MediaAsset> {
  const asset = await db.mediaAsset.findUnique({ where: { id: assetId } });
  if (!asset || asset.ownerId !== auth.userId || asset.status === "DELETED") {
    throw new NotFoundError();
  }
  return asset;
}

/**
 * O navegador avisa que terminou o envio. Confere tamanho e formato reais antes de
 * mandar processar; arquivo que não confere é recusado e apagado.
 */
export async function completeUpload(
  deps: MediaDeps,
  auth: AuthContext,
  assetId: string,
): Promise<MediaAssetDto> {
  const { prisma, storage, boss } = deps;
  const asset = await ownAsset(prisma, auth, assetId);
  if (asset.status !== "PENDING_UPLOAD") return toMediaDto(asset);

  const stored = await storage.stat(asset.bucket, asset.storageKey);
  if (!stored) throw new ConflictError(MEDIA_MESSAGES.notUploaded);

  let reason: string | null = null;
  if (BigInt(stored.sizeBytes) > asset.declaredBytes) {
    reason = "too_large";
  } else {
    const head = await storage.readRange(asset.bucket, asset.storageKey, 0, SIGNATURE_BYTES);
    if (!matchesDeclared(detectType(head), asset.mimeType)) reason = "type_mismatch";
  }

  if (reason) {
    await storage.delete(asset.bucket, asset.storageKey);
    const rejected = await prisma.mediaAsset.update({
      where: { id: asset.id },
      data: { status: "REJECTED", statusReason: reason, sizeBytes: null },
    });
    return toMediaDto(rejected);
  }

  const updated = await prisma.$transaction(async (tx) => {
    // Só uma requisição avança o estado (duas abas, clique duplo).
    const moved = await tx.mediaAsset.updateMany({
      where: { id: asset.id, status: "PENDING_UPLOAD" },
      data: { status: "PROCESSING", sizeBytes: BigInt(stored.sizeBytes) },
    });
    if (moved.count === 1) {
      await boss.send(QUEUE.mediaProcess, { assetId: asset.id }, { db: fromPrisma(tx) });
    }
    return tx.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } });
  });
  return toMediaDto(updated);
}

export async function getOwnMedia(
  db: Db,
  auth: AuthContext,
  assetId: string,
): Promise<MediaAssetDto> {
  return toMediaDto(await ownAsset(db, auth, assetId));
}

/** Endereço de uma variante já pronta. Público: estável; privado: assinado e curto. */
export async function mediaUrl(
  deps: Pick<MediaDeps, "prisma" | "storage">,
  asset: MediaAsset,
  variant: MediaVariant,
  /** Limites já carregados (evita uma consulta por arquivo em listas). */
  preloadedLimits?: MediaLimits,
): Promise<MediaUrlResponse> {
  if (asset.status !== "READY") throw new ConflictError(MEDIA_MESSAGES.notReady);
  // Vídeo não tem variantes (D64): entrega o original.
  const key = asset.kind === "VIDEO" ? asset.storageKey : variantsOf(asset)[variant]?.key;
  if (!key) throw new NotFoundError();
  if (asset.bucket === "PUBLIC") return { url: deps.storage.publicUrl(key), expiresAt: null };
  const limits = preloadedLimits ?? (await getMediaLimits(deps.prisma));
  const url = await deps.storage.createReadUrl({
    bucket: "PRIVATE",
    key,
    expiresInSeconds: limits.readUrlTtlSeconds,
  });
  return {
    url,
    expiresAt: new Date(Date.now() + limits.readUrlTtlSeconds * 1000).toISOString(),
  };
}

/**
 * URL de mídia para quem enviou. Ver mídia de post de outra pessoa passa pela regra de
 * acesso do post (Fase 2, módulo de posts), nunca por aqui.
 */
export async function ownMediaUrl(
  deps: Pick<MediaDeps, "prisma" | "storage">,
  auth: AuthContext,
  assetId: string,
  variant: MediaVariant,
): Promise<MediaUrlResponse> {
  return mediaUrl(deps, await ownAsset(deps.prisma, auth, assetId), variant);
}

export async function deleteMedia(
  deps: Pick<MediaDeps, "prisma" | "storage">,
  auth: AuthContext,
  assetId: string,
  meta: RequestMeta,
): Promise<void> {
  const asset = await ownAsset(deps.prisma, auth, assetId);
  // Evidência preservada (§15.1): quem enviou não apaga.
  if (asset.status === "QUARANTINED") throw new ForbiddenError();
  // Arquivo de um post: sai pela edição do post, para o post não ficar com mídia quebrada.
  const attached = await deps.prisma.postMedia.findFirst({
    where: { OR: [{ mediaId: asset.id }, { posterId: asset.id }] },
    select: { postId: true },
  });
  if (attached)
    throw new ConflictError("Este arquivo está em um post. Tire-o pelo editor do post.");
  await deps.prisma.$transaction(async (tx) => {
    await tx.mediaAsset.update({
      where: { id: asset.id },
      data: { status: "DELETED", deletedAt: new Date() },
    });
    await recordAudit(
      tx,
      {
        action: "media.deleted",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "MediaAsset",
        resourceId: asset.id,
      },
      meta,
    );
  });
  await removeObjects(deps.storage, asset);
}

/** Apaga o original e as variantes (idempotente). */
export async function removeObjects(storage: StorageProvider, asset: MediaAsset): Promise<void> {
  await storage.delete(asset.bucket, asset.storageKey);
  for (const variant of Object.values(variantsOf(asset))) {
    await storage.delete(asset.bucket, variant.key);
  }
}
