/**
 * Conferência do formato real pelo começo do arquivo (§7.2): o tipo declarado pelo
 * navegador não vale nada sozinho. Formatos aceitos no MVP (D64, D69).
 */
export type DetectedType =
  "image/jpeg" | "image/png" | "image/webp" | "video/mp4" | "video/quicktime";

/** Quantos bytes do começo bastam para reconhecer os formatos aceitos. */
export const SIGNATURE_BYTES = 32;

function ascii(bytes: Buffer, start: number, length: number): string {
  return bytes.subarray(start, start + length).toString("latin1");
}

/** Marcas ("brands") de contêiner ISO de vídeo MP4 aceitas. */
const MP4_BRANDS = new Set([
  "isom",
  "iso2",
  "iso4",
  "iso5",
  "iso6",
  "mp41",
  "mp42",
  "avc1",
  "M4V ",
  "MSNV",
  "dash",
]);

export function detectType(bytes: Buffer): DetectedType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "image/png";
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return "image/webp";
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") {
    const brand = ascii(bytes, 8, 4);
    if (brand === "qt  ") return "video/quicktime";
    if (MP4_BRANDS.has(brand)) return "video/mp4";
    return null;
  }
  return null;
}

/** O arquivo é do tipo declarado? (MP4 e MOV são aceitos um pelo outro: mesmo contêiner.) */
export function matchesDeclared(detected: DetectedType | null, declared: string): boolean {
  if (detected === null) return false;
  if (detected === declared) return true;
  const videos = new Set(["video/mp4", "video/quicktime"]);
  return videos.has(detected) && videos.has(declared);
}
