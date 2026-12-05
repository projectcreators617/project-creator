/**
 * Processamento de imagem (§7.2): corrige a orientação, REMOVE todos os metadados (EXIF,
 * inclusive GPS) e gera as variantes em WebP. O sharp só copia metadados quando pedido
 * (`withMetadata`/`keepMetadata`), e aqui isso nunca acontece.
 */
import sharp, { type Metadata } from "sharp";
import type { MediaVariant } from "@pc/contracts";

/** Maior lado de cada variante, em pixels. */
export const VARIANT_SIZES: Readonly<Record<MediaVariant, number>> = {
  thumb: 320,
  medium: 1280,
  full: 2560,
};

/** Imagens acima disso são recusadas (proteção contra "bombas" de descompressão). */
const MAX_INPUT_PIXELS = 100_000_000;

export interface ImageVariant {
  name: MediaVariant;
  data: Buffer;
  width: number;
  height: number;
}

export interface ProcessedImage {
  /** Dimensões da imagem já na orientação correta. */
  width: number;
  height: number;
  variants: ImageVariant[];
}

export class InvalidImageError extends Error {
  override name = "InvalidImageError";
}

export async function processImage(input: Buffer): Promise<ProcessedImage> {
  let metadata: Metadata;
  try {
    metadata = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch (error) {
    throw new InvalidImageError("Imagem ilegível.", { cause: error });
  }
  if (!metadata.width || !metadata.height) throw new InvalidImageError("Imagem sem dimensões.");
  // Orientações EXIF 5 a 8 giram 90°: largura e altura trocam de lugar.
  const rotated = (metadata.orientation ?? 1) >= 5;
  const width = rotated ? metadata.height : metadata.width;
  const height = rotated ? metadata.width : metadata.height;

  const base = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).rotate();
  const variants: ImageVariant[] = [];
  try {
    for (const [name, size] of Object.entries(VARIANT_SIZES) as [MediaVariant, number][]) {
      const { data, info } = await base
        .clone()
        .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });
      variants.push({ name, data, width: info.width, height: info.height });
    }
  } catch (error) {
    throw new InvalidImageError("Imagem corrompida.", { cause: error });
  }
  return { width, height, variants };
}
