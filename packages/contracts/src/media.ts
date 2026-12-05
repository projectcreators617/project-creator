/**
 * Contratos de mídia (PRODUCT_SPEC §7.2, D64, D69): pedido de envio, conclusão e leitura.
 */
import { z } from "zod";

export const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const VIDEO_MIME_TYPES = ["video/mp4", "video/quicktime"] as const;
export const MEDIA_MIME_TYPES = [...IMAGE_MIME_TYPES, ...VIDEO_MIME_TYPES] as const;

export const MEDIA_MESSAGES = {
  typeNotAllowed: "Formato não aceito. Envie JPEG, PNG ou WebP (imagens) ou MP4 ou MOV (vídeos).",
  imageOnly: "Aqui só vale imagem: JPEG, PNG ou WebP.",
  tooLarge: (limit: string) => `Arquivo grande demais. O limite é ${limit}.`,
  quotaExceeded: "Seu espaço de armazenamento acabou. Apague arquivos que não usa mais.",
  notUploaded: "O arquivo ainda não chegou. Envie de novo.",
  mismatch: "O conteúdo do arquivo não corresponde ao formato informado.",
  notReady: "Este arquivo ainda está sendo processado.",
} as const;

export const mediaPurposeSchema = z.enum(["AVATAR", "COVER", "POST", "POST_PREVIEW"]);
export type MediaPurpose = z.infer<typeof mediaPurposeSchema>;

export const mediaStatusSchema = z.enum([
  "PENDING_UPLOAD",
  "PROCESSING",
  "READY",
  "REJECTED",
  "QUARANTINED",
  "DELETED",
]);
export type MediaStatus = z.infer<typeof mediaStatusSchema>;

export const mediaVariantSchema = z.enum(["thumb", "medium", "full"]);
export type MediaVariant = z.infer<typeof mediaVariantSchema>;

export const uploadRequestSchema = z.object({
  purpose: mediaPurposeSchema,
  mimeType: z.enum(MEDIA_MIME_TYPES, { error: MEDIA_MESSAGES.typeNotAllowed }),
  /** Tamanho do arquivo em bytes, informado pelo navegador (conferido no envio). */
  sizeBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});
export type UploadRequest = z.infer<typeof uploadRequestSchema>;

export const uploadResponseSchema = z.object({
  assetId: z.uuid(),
  upload: z.object({
    url: z.string(),
    method: z.literal("PUT"),
    headers: z.record(z.string(), z.string()),
  }),
  expiresAt: z.iso.datetime(),
});
export type UploadResponse = z.infer<typeof uploadResponseSchema>;

export const mediaAssetSchema = z.object({
  id: z.uuid(),
  kind: z.enum(["IMAGE", "VIDEO"]),
  purpose: mediaPurposeSchema,
  status: mediaStatusSchema,
  mimeType: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  /** Texto para quem enviou quando o arquivo foi recusado. */
  statusMessage: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type MediaAsset = z.infer<typeof mediaAssetSchema>;

export const mediaUrlQuerySchema = z.object({ variant: mediaVariantSchema.default("medium") });

export const mediaUrlResponseSchema = z.object({
  url: z.string(),
  /** Nulo para arquivos públicos (endereço estável). */
  expiresAt: z.iso.datetime().nullable(),
});
export type MediaUrlResponse = z.infer<typeof mediaUrlResponseSchema>;
