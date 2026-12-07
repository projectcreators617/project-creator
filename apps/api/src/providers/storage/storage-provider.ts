/**
 * Armazenamento de arquivos (D63). Em produção: Cloudflare R2 com URLs pré-assinadas;
 * em desenvolvimento e testes: pasta local com o mesmo contrato (URLs assinadas pela API).
 * As chaves são sempre geradas pelo servidor.
 */
export type StorageBucketName = "PUBLIC" | "PRIVATE";

export interface UploadTarget {
  /** Endereço para o navegador enviar o arquivo (PUT com o corpo bruto). */
  url: string;
  method: "PUT";
  /** Cabeçalhos que o navegador deve enviar exatamente como estão. */
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface StoredObject {
  sizeBytes: number;
}

export interface StorageProvider {
  readonly name: string;
  /** URL de envio de uso único, limitada ao tipo e tamanho declarados. */
  createUploadUrl(input: {
    bucket: StorageBucketName;
    key: string;
    contentType: string;
    maxBytes: number;
    expiresInSeconds: number;
  }): Promise<UploadTarget>;
  /** URL de leitura assinada e curta (mídia privada, §7.3). */
  createReadUrl(input: {
    bucket: StorageBucketName;
    key: string;
    expiresInSeconds: number;
  }): Promise<string>;
  /** Endereço estável de um arquivo do bucket público (avatares, capas, prévias). */
  publicUrl(key: string): string;
  stat(bucket: StorageBucketName, key: string): Promise<StoredObject | null>;
  /** Bytes [start, end) do arquivo: para conferir a assinatura do formato (magic bytes). */
  readRange(bucket: StorageBucketName, key: string, start: number, end: number): Promise<Buffer>;
  read(bucket: StorageBucketName, key: string): Promise<Buffer>;
  /** SHA-256 em hexadecimal, lendo em fluxo (vídeos de até 1 GB). */
  sha256(bucket: StorageBucketName, key: string): Promise<string>;
  write(bucket: StorageBucketName, key: string, data: Buffer, contentType: string): Promise<void>;
  /** Apaga se existir (idempotente). */
  delete(bucket: StorageBucketName, key: string): Promise<void>;
}

/** Tipo de conteúdo pela extensão da chave (as chaves sempre têm extensão). */
export const CONTENT_TYPES: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
  mov: "video/quicktime",
  // Cópia dos dados do titular (§14).
  json: "application/json",
  txt: "text/plain; charset=utf-8",
};

export const EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

/** Chave segura: gerada pelo servidor, sem "..", sem barra inicial. */
export function isSafeKey(key: string): boolean {
  return /^[a-z0-9][a-z0-9/_-]*\.[a-z0-9]+$/.test(key) && !key.includes("..") && key.length <= 300;
}

export function contentTypeOf(key: string): string {
  const extension = key.slice(key.lastIndexOf(".") + 1);
  return CONTENT_TYPES[extension] ?? "application/octet-stream";
}
