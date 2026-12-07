/**
 * `pnpm --filter @pc/api reencrypt [--dry-run]`: recifra os dados guardados com a chave ativa
 * (DATA_ENCRYPTION_ACTIVE_KEY_VERSION). Ver docs/runbooks/vazamento-de-credencial.md.
 */
import { createPrismaClient } from "@pc/db";
import { loadConfig } from "./config/env.js";
import { createEncryptor } from "./shared/security/index.js";
import { reencryptStoredSecrets } from "./shared/security/reencrypt.js";

const dryRun = process.argv.includes("--dry-run");
const config = loadConfig(process.env);
const prisma = createPrismaClient(config.DATABASE_URL);
try {
  const encryptor = createEncryptor(config);
  const result = await reencryptStoredSecrets(prisma, encryptor, { dryRun });
  process.stdout.write(
    `[reencrypt] chave ativa v${encryptor.activeVersion}${dryRun ? " (simulação)" : ""}: ` +
      `${result.twoFactorSecrets} segredos de 2FA e ${result.payoutAccounts} dados de recebimento ` +
      `${dryRun ? "precisam ser recifrados" : "recifrados"}.\n`,
  );
} finally {
  await prisma.$disconnect();
}
