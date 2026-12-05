import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { Config } from "../../config/env.js";
import { LocalStorageProvider } from "./local-storage-provider.js";
import { storageSigningKey } from "./signed-token.js";
import type { StorageProvider } from "./storage-provider.js";

export * from "./storage-provider.js";
export { LocalStorageProvider, LOCAL_STORAGE_URL_PREFIX } from "./local-storage-provider.js";
export { storageSigningKey, verifyStorageToken } from "./signed-token.js";

/** Pasta relativa é resolvida a partir da raiz do monorepo (API e worker veem a mesma). */
export function resolveStorageDir(dir: string, from = process.cwd()): string {
  if (isAbsolute(dir)) return dir;
  let current = resolve(from);
  while (!existsSync(join(current, "pnpm-workspace.yaml"))) {
    const parent = dirname(current);
    if (parent === current) return resolve(from, dir);
    current = parent;
  }
  return join(current, dir);
}

export function createStorageProvider(config: Config): StorageProvider {
  // Só existe o driver local enquanto a conta do R2 não é criada (D63); a configuração
  // recusa "local" em staging e produção.
  return new LocalStorageProvider(
    resolveStorageDir(config.STORAGE_LOCAL_DIR),
    storageSigningKey(config.CSRF_SECRET),
  );
}
