import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  hotp,
  otpauthUri,
  timeStepAt,
  totpAt,
  verifyTotp,
} from "./totp.js";

// Segredo dos vetores de teste da RFC 6238 (Apêndice B), modo SHA1.
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890", "ascii"));

describe("TOTP — vetores da RFC 6238 (SHA1, 8 dígitos)", () => {
  it.each([
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
    [20000000000, "65353130"],
  ])("tempo %i -> %s", (seconds, expected) => {
    expect(totpAt(RFC_SECRET, new Date(seconds * 1000), 8)).toBe(expected);
  });

  it("HOTP — vetores da RFC 4226 (Apêndice D)", () => {
    const secret = Buffer.from("12345678901234567890", "ascii");
    expect([0, 1, 2, 9].map((counter) => hotp(secret, counter))).toEqual([
      "755224",
      "287082",
      "359152",
      "520489",
    ]);
  });
});

describe("verifyTotp", () => {
  const secret = generateTotpSecret();
  const now = new Date("2026-12-05T12:00:10Z");

  it("aceita o código atual e os vizinhos (±30 s), recusa o resto", () => {
    expect(verifyTotp(secret, totpAt(secret, now), now, null)).toBe(timeStepAt(now));
    expect(
      verifyTotp(secret, totpAt(secret, new Date(now.getTime() - 30_000)), now, null),
    ).not.toBeNull();
    expect(
      verifyTotp(secret, totpAt(secret, new Date(now.getTime() + 30_000)), now, null),
    ).not.toBeNull();
    expect(
      verifyTotp(secret, totpAt(secret, new Date(now.getTime() - 90_000)), now, null),
    ).toBeNull();
  });

  it("não aceita o mesmo código duas vezes (passo já usado)", () => {
    const step = verifyTotp(secret, totpAt(secret, now), now, null);
    expect(verifyTotp(secret, totpAt(secret, now), now, step)).toBeNull();
  });

  it("recusa formatos inválidos", () => {
    expect(verifyTotp(secret, "12345", now, null)).toBeNull();
    expect(verifyTotp(secret, "abcdef", now, null)).toBeNull();
  });
});

describe("base32 e URI", () => {
  it("ida e volta", () => {
    const bytes = Buffer.from([0, 1, 2, 250, 255, 128, 64]);
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
    expect(base32Encode(Buffer.from("foobar"))).toBe("MZXW6YTBOI"); // RFC 4648 §10
  });

  it("segredo de 160 bits e URI otpauth com emissor", () => {
    const secret = generateTotpSecret();
    expect(base32Decode(secret)).toHaveLength(20);
    const uri = otpauthUri({ issuer: "PROJECT CREATOR", account: "a@b.com", secret });
    expect(uri).toMatch(/^otpauth:\/\/totp\/PROJECT%20CREATOR:a%40b\.com\?secret=/);
    expect(uri).toContain("issuer=PROJECT+CREATOR");
  });
});

describe("códigos de recuperação", () => {
  it("10 códigos distintos no formato xxxxx-xxxxx", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
  });

  it("hash ignora maiúsculas, espaços e hífen", () => {
    expect(hashRecoveryCode("ABCDE-FGHJK")).toBe(hashRecoveryCode(" abcde fghjk "));
    expect(hashRecoveryCode("abcdefghjk")).toBe(hashRecoveryCode("abcde-fghjk"));
  });
});
