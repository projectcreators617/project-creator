import { describe, expect, it } from "vitest";
import { parseOptions } from "@node-rs/argon2";
import {
  dummyPasswordHash,
  hashPassword,
  passwordNeedsRehash,
  PASSWORD_HASH_PARAMS,
  verifyPassword,
} from "./password.js";

describe("hash de senha", () => {
  it("usa argon2id com os parâmetros configurados", async () => {
    const hashed = await hashPassword("uma senha longa o bastante");
    expect(hashed.startsWith("$argon2id$")).toBe(true);
    const options = parseOptions(hashed);
    expect(options.memoryCost).toBe(PASSWORD_HASH_PARAMS.memoryCost);
    expect(options.timeCost).toBe(PASSWORD_HASH_PARAMS.timeCost);
    expect(passwordNeedsRehash(hashed)).toBe(false);
  });

  it("gera hashes diferentes para a mesma senha (salt aleatório)", async () => {
    const a = await hashPassword("mesma senha 123");
    const b = await hashPassword("mesma senha 123");
    expect(a).not.toBe(b);
  });

  it("confere senha correta e recusa incorreta", async () => {
    const hashed = await hashPassword("Correta-123456");
    expect(await verifyPassword(hashed, "Correta-123456")).toBe(true);
    expect(await verifyPassword(hashed, "correta-123456")).toBe(false);
  });

  it("trata hash corrompido como senha incorreta, sem lançar", async () => {
    expect(await verifyPassword("nao-e-um-hash", "qualquer")).toBe(false);
    expect(passwordNeedsRehash("nao-e-um-hash")).toBe(true);
  });

  it("pede rehash para parâmetros mais fracos", async () => {
    const { hash } = await import("@node-rs/argon2");
    const weak = await hash("senha", { ...PASSWORD_HASH_PARAMS, memoryCost: 8192 });
    expect(passwordNeedsRehash(weak)).toBe(true);
  });

  it("hash fictício é válido e reaproveitado", async () => {
    const a = await dummyPasswordHash();
    expect(a).toBe(await dummyPasswordHash());
    expect(await verifyPassword(a, "outra coisa")).toBe(false);
  });
});
