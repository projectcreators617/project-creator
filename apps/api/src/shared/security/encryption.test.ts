import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DataEncryptor, DecryptionError, parseKeyring } from "./encryption.js";

const key1 = randomBytes(32).toString("base64");
const key2 = randomBytes(32).toString("base64");

describe("parseKeyring", () => {
  it("lê várias versões", () => {
    const ring = parseKeyring(`1:${key1}, 2:${key2}`, 2);
    expect([...ring.keys.keys()]).toEqual([1, 2]);
    expect(ring.activeVersion).toBe(2);
  });

  it("recusa chave com tamanho errado, versão ativa ausente, duplicada ou formato inválido", () => {
    expect(() => parseKeyring(`1:${randomBytes(16).toString("base64")}`, 1)).toThrow(/32 bytes/);
    expect(() => parseKeyring(`1:${key1}`, 2)).toThrow(/ativa/);
    expect(() => parseKeyring(`1:${key1},1:${key2}`, 1)).toThrow(/duplicada/);
    expect(() => parseKeyring(`abc`, 1)).toThrow(/Formato/);
  });

  it("não expõe o valor da chave na mensagem de erro", () => {
    const short = randomBytes(10).toString("base64");
    try {
      parseKeyring(`1:${short}`, 1);
    } catch (error) {
      expect(String(error)).not.toContain(short);
    }
  });
});

describe("DataEncryptor", () => {
  const encryptor = new DataEncryptor(parseKeyring(`1:${key1}`, 1));

  it("cifra e decifra, com IV aleatório", () => {
    const a = encryptor.encrypt("segredo TOTP", "totp:user-1");
    const b = encryptor.encrypt("segredo TOTP", "totp:user-1");
    expect(a).not.toBe(b);
    expect(a).not.toContain("segredo");
    expect(encryptor.decrypt(a, "totp:user-1")).toBe("segredo TOTP");
    expect(DataEncryptor.keyVersionOf(a)).toBe(1);
  });

  it("recusa contexto diferente (dado copiado para outro dono)", () => {
    const payload = encryptor.encrypt("segredo", "totp:user-1");
    expect(() => encryptor.decrypt(payload, "totp:user-2")).toThrow(DecryptionError);
  });

  it("recusa dado adulterado", () => {
    const payload = encryptor.encrypt("segredo", "ctx");
    const parts = payload.split(".");
    const data = Buffer.from(parts[2] ?? "", "base64url");
    data[0] = (data[0] ?? 0) ^ 0xff;
    parts[2] = data.toString("base64url");
    expect(() => encryptor.decrypt(parts.join("."), "ctx")).toThrow(DecryptionError);
    expect(() => encryptor.decrypt("lixo", "ctx")).toThrow(DecryptionError);
  });

  it("rotação: decifra dados da chave antiga e cifra com a nova", () => {
    const old = encryptor.encrypt("antigo", "ctx");
    const rotated = new DataEncryptor(parseKeyring(`1:${key1},2:${key2}`, 2));
    expect(rotated.decrypt(old, "ctx")).toBe("antigo");
    expect(DataEncryptor.keyVersionOf(rotated.encrypt("novo", "ctx"))).toBe(2);
  });

  it("chave removida não decifra mais", () => {
    const payload = encryptor.encrypt("x", "ctx");
    const onlyNew = new DataEncryptor(parseKeyring(`2:${key2}`, 2));
    expect(() => onlyNew.decrypt(payload, "ctx")).toThrow(DecryptionError);
  });
});
