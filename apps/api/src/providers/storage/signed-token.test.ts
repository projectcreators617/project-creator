import { describe, expect, it } from "vitest";
import { createStorageToken, storageSigningKey, verifyStorageToken } from "./signed-token.js";

const key = storageSigningKey("segredo-de-teste-com-mais-de-32-caracteres");
const payload = { op: "get" as const, b: "PRIVATE" as const, k: "variants/a/b/full.webp" };

describe("token de armazenamento", () => {
  it("vale até expirar", () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    const token = createStorageToken({ ...payload, exp }, key);
    expect(verifyStorageToken(token, key)).toMatchObject({ k: payload.k, op: "get" });
    expect(verifyStorageToken(token, key, (exp + 1) * 1000)).toBeNull();
  });

  it("recusa token alterado ou assinado com outra chave", () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    const token = createStorageToken({ ...payload, exp }, key);
    const [body, signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...payload, k: "outra/chave.webp", exp })).toString(
      "base64url",
    );
    expect(verifyStorageToken(`${forged}.${signature}`, key)).toBeNull();
    expect(verifyStorageToken(`${body}.${signature}x`, key)).toBeNull();
    expect(
      verifyStorageToken(token, storageSigningKey("outro-segredo-com-mais-de-32-caracteres!")),
    ).toBeNull();
    expect(verifyStorageToken("lixo", key)).toBeNull();
  });
});
