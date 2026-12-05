/**
 * Armazenamento em pasta local, só para desenvolvimento e testes (D63). Imita o R2:
 * o navegador recebe URLs assinadas e curtas, servidas pela própria API em
 * /v1/storage/local/<token>; o bucket público é servido em /v1/storage/public/<chave>.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { createStorageToken } from "./signed-token.js";
import {
  isSafeKey,
  type StorageBucketName,
  type StorageProvider,
  type StoredObject,
  type UploadTarget,
} from "./storage-provider.js";

/** Prefixo das URLs vistas pelo navegador (o site repassa /api/v1 para a API). */
export const LOCAL_STORAGE_URL_PREFIX = "/api/v1/storage";

export class LocalStorageProvider implements StorageProvider {
  readonly name = "local";
  private readonly root: string;

  constructor(
    root: string,
    private readonly signingKey: Buffer,
  ) {
    this.root = resolve(root);
  }

  /** Caminho no disco, garantidamente dentro da pasta do bucket. */
  path(bucket: StorageBucketName, key: string): string {
    if (!isSafeKey(key)) throw new Error("Chave de armazenamento inválida.");
    const base = join(this.root, bucket.toLowerCase());
    const full = resolve(base, key);
    if (!full.startsWith(base + sep)) throw new Error("Chave fora do armazenamento.");
    return full;
  }

  async createUploadUrl(input: {
    bucket: StorageBucketName;
    key: string;
    contentType: string;
    maxBytes: number;
    expiresInSeconds: number;
  }): Promise<UploadTarget> {
    this.path(input.bucket, input.key);
    const expiresAt = new Date(Date.now() + input.expiresInSeconds * 1000);
    const token = createStorageToken(
      {
        op: "put",
        b: input.bucket,
        k: input.key,
        exp: Math.floor(expiresAt.getTime() / 1000),
        ct: input.contentType,
        max: input.maxBytes,
      },
      this.signingKey,
    );
    return {
      url: `${LOCAL_STORAGE_URL_PREFIX}/local/${token}`,
      method: "PUT",
      headers: { "content-type": input.contentType },
      expiresAt,
    };
  }

  async createReadUrl(input: {
    bucket: StorageBucketName;
    key: string;
    expiresInSeconds: number;
  }): Promise<string> {
    this.path(input.bucket, input.key);
    const token = createStorageToken(
      {
        op: "get",
        b: input.bucket,
        k: input.key,
        exp: Math.floor(Date.now() / 1000) + input.expiresInSeconds,
      },
      this.signingKey,
    );
    return `${LOCAL_STORAGE_URL_PREFIX}/local/${token}`;
  }

  publicUrl(key: string): string {
    this.path("PUBLIC", key);
    return `${LOCAL_STORAGE_URL_PREFIX}/public/${key}`;
  }

  async stat(bucket: StorageBucketName, key: string): Promise<StoredObject | null> {
    try {
      const info = await stat(this.path(bucket, key));
      return info.isFile() ? { sizeBytes: info.size } : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async readRange(
    bucket: StorageBucketName,
    key: string,
    start: number,
    end: number,
  ): Promise<Buffer> {
    const handle = await open(this.path(bucket, key), "r");
    try {
      const buffer = Buffer.alloc(Math.max(0, end - start));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }

  async read(bucket: StorageBucketName, key: string): Promise<Buffer> {
    return readFile(this.path(bucket, key));
  }

  async sha256(bucket: StorageBucketName, key: string): Promise<string> {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(this.path(bucket, key))) hash.update(chunk);
    return hash.digest("hex");
  }

  async write(bucket: StorageBucketName, key: string, data: Buffer): Promise<void> {
    const target = this.path(bucket, key);
    await mkdir(dirname(target), { recursive: true });
    // Grava num temporário e renomeia: quem lê nunca vê arquivo pela metade.
    const temporary = `${target}.${process.pid}.tmp`;
    await writeFile(temporary, data);
    await rename(temporary, target);
  }

  async delete(bucket: StorageBucketName, key: string): Promise<void> {
    await rm(this.path(bucket, key), { force: true });
  }
}
