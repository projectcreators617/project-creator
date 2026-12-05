import { describe, expect, it } from "vitest";
import { detectType, matchesDeclared } from "./magic-bytes.js";

const bytes = (...values: number[]) => Buffer.from(values);
const ftyp = (brand: string) =>
  Buffer.concat([bytes(0, 0, 0, 0x20), Buffer.from(`ftyp${brand}`, "latin1"), Buffer.alloc(8)]);

describe("detectType", () => {
  it("reconhece JPEG, PNG e WebP pelos primeiros bytes", () => {
    expect(detectType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(detectType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("image/png");
    expect(detectType(Buffer.from("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ", "latin1"))).toBe(
      "image/webp",
    );
  });

  it("reconhece MP4 e MOV pela caixa ftyp", () => {
    expect(detectType(ftyp("isom"))).toBe("video/mp4");
    expect(detectType(ftyp("mp42"))).toBe("video/mp4");
    expect(detectType(ftyp("qt  "))).toBe("video/quicktime");
  });

  it("recusa o resto: HTML, SVG, PDF, HEIC, GIF, vazio", () => {
    for (const sample of [
      Buffer.from("<!doctype html><script>", "latin1"),
      Buffer.from("<svg xmlns=", "latin1"),
      Buffer.from("%PDF-1.7", "latin1"),
      ftyp("heic"),
      Buffer.from("GIF89a", "latin1"),
      Buffer.alloc(0),
    ]) {
      expect(detectType(sample)).toBeNull();
    }
  });
});

describe("matchesDeclared", () => {
  it("exige o mesmo tipo; MP4 e MOV são intercambiáveis", () => {
    expect(matchesDeclared("image/png", "image/png")).toBe(true);
    expect(matchesDeclared("image/png", "image/jpeg")).toBe(false);
    expect(matchesDeclared("video/quicktime", "video/mp4")).toBe(true);
    expect(matchesDeclared(null, "image/png")).toBe(false);
  });
});
