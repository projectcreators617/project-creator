import type { Config } from "../../config/env.js";
import { DataEncryptor, parseKeyring } from "./encryption.js";

export function createEncryptor(config: Config): DataEncryptor {
  return new DataEncryptor(
    parseKeyring(config.DATA_ENCRYPTION_KEYS, config.DATA_ENCRYPTION_ACTIVE_KEY_VERSION),
  );
}
