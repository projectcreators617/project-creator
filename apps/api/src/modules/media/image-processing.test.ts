import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { InvalidImageError, processImage } from "./image-processing.js";

async function photoWithGps(): Promise<Buffer> {
  return sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#0f766e" } })
    .withExif({
      IFD0: { Make: "Celular", Model: "Teste" },
      IFD3: { GPSLatitudeRef: "S", GPSLatitude: "23/1 33/1 0/1" },
    })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
}

describe("processImage", () => {
  it("gera miniatura, média e cheia em WebP, sem nenhum metadado", async () => {
    const input = await photoWithGps();
    expect((await sharp(input).metadata()).exif).toBeDefined();

    const result = await processImage(input);
    // Orientação 6 gira 90°: retrato.
    expect({ width: result.width, height: result.height }).toEqual({ width: 2000, height: 3000 });
    expect(result.variants.map((v) => v.name)).toEqual(["thumb", "medium", "full"]);
    for (const variant of result.variants) {
      const meta = await sharp(variant.data).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.exif).toBeUndefined();
      expect(meta.icc).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(Math.max(variant.width, variant.height)).toBeLessThanOrEqual(2560);
      expect(variant.height).toBeGreaterThan(variant.width);
    }
  });

  it("não amplia imagem pequena", async () => {
    const small = await sharp({
      create: { width: 200, height: 100, channels: 3, background: "#ffffff" },
    })
      .png()
      .toBuffer();
    const result = await processImage(small);
    expect(result.variants.every((v) => v.width === 200 && v.height === 100)).toBe(true);
  });

  it("recusa arquivo que não é imagem de verdade", async () => {
    await expect(processImage(Buffer.from("\xff\xd8\xff mas não é JPEG"))).rejects.toThrow(
      InvalidImageError,
    );
  });
});
