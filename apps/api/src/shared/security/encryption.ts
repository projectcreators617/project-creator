import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Criptografia de dados sensíveis na aplicação (PRODUCT_SPEC §13): AES-256-GCM.
 *
 * Formato: `v<versão>.<iv>.<ciphertext>.<tag>` (base64url). A versão permite rotação:
 * cifra sempre com a chave ativa, decifra com a chave indicada no próprio dado.
 * `context` (AAD) amarra o dado ao seu dono/finalidade: um segredo copiado para outro
 * registro não decifra.
 */
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_BYTES = 32;

export class DecryptionError extends Error {
  constructor() {
    super("Não foi possível decifrar o dado.");
    this.name = "DecryptionError";
  }
}

export interface EncryptionKeyring {
  activeVersion: number;
  keys: ReadonlyMap<number, Buffer>;
}

/** Lê `"1:<base64>,2:<base64>"`. Lança se alguma chave não tiver 32 bytes. */
export function parseKeyring(spec: string, activeVersion: number): EncryptionKeyring {
  const keys = new Map<number, Buffer>();
  for (const entry of spec
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)) {
    const separator = entry.indexOf(":");
    const version = Number(entry.slice(0, separator));
    const key = Buffer.from(entry.slice(separator + 1), "base64");
    if (separator < 1 || !Number.isInteger(version) || version < 1) {
      throw new Error("Formato de chave inválido (esperado <versão>:<base64>).");
    }
    if (key.length !== KEY_BYTES) {
      throw new Error(`A chave da versão ${version} deve ter ${KEY_BYTES} bytes.`);
    }
    if (keys.has(version)) throw new Error(`Versão de chave duplicada: ${version}.`);
    keys.set(version, key);
  }
  if (!keys.has(activeVersion)) {
    throw new Error(`A versão ativa ${activeVersion} não existe entre as chaves.`);
  }
  return { activeVersion, keys };
}

export class DataEncryptor {
  constructor(private readonly keyring: EncryptionKeyring) {}

  get activeVersion(): number {
    return this.keyring.activeVersion;
  }

  encrypt(plaintext: string, context: string): string {
    const version = this.keyring.activeVersion;
    const key = this.keyring.keys.get(version);
    if (!key) throw new Error("Chave ativa ausente.");
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, iv);
    cipher.setAAD(Buffer.from(context, "utf8"));
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [`v${version}`, iv, ciphertext, tag]
      .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
      .join(".");
  }

  decrypt(payload: string, context: string): string {
    const [versionPart, ivPart, dataPart, tagPart, ...rest] = payload.split(".");
    if (!versionPart || !ivPart || dataPart === undefined || !tagPart || rest.length > 0) {
      throw new DecryptionError();
    }
    const key = this.keyring.keys.get(Number(versionPart.replace(/^v/, "")));
    if (!key) throw new DecryptionError();
    try {
      const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivPart, "base64url"));
      decipher.setAAD(Buffer.from(context, "utf8"));
      decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
      return Buffer.concat([
        decipher.update(Buffer.from(dataPart, "base64url")),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      // Tag inválida = dado adulterado, chave errada ou contexto errado. Motivo não é exposto.
      throw new DecryptionError();
    }
  }

  /** Versão da chave usada num dado cifrado (para saber o que precisa ser recifrado). */
  static keyVersionOf(payload: string): number {
    return Number(payload.split(".", 1)[0]?.replace(/^v/, ""));
  }
}
