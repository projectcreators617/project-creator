/**
 * `pnpm --filter @pc/api reapply-deletions (--from-db <url> | --ids <arquivo>) [--apply]`
 *
 * Depois de restaurar um backup, anonimiza de novo as contas excluídas depois dele. A lista vem
 * da auditoria de uma cópia do banco de antes da restauração (`--from-db`) ou de um arquivo
 * com ids, um por linha ou linhas de log `"event":"privacy.account.deleted"` (`--ids`).
 * Sem `--apply`, só mostra o que faria. Ver docs/runbooks/restaurar-backup.md.
 */
import { readFileSync } from "node:fs";
import { createPrismaClient } from "@pc/db";
import { loadConfig } from "./config/env.js";
import { createQueue, ensureQueues } from "./jobs/queue.js";
import {
  deletedUserIdsFromAudit,
  reapplyDeletions,
  userIdsFromText,
} from "./modules/privacy/reapply-deletions.js";
import { createPaymentProvider } from "./providers/payments/index.js";
import { createStorageProvider } from "./providers/storage/index.js";
import { createEncryptor } from "./shared/security/index.js";

function option(name: string): string | null {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? (process.argv[index + 1] ?? null) : null;
}

const apply = process.argv.includes("--apply");
const fromDb = option("from-db");
const idsFile = option("ids");
if (Boolean(fromDb) === Boolean(idsFile)) {
  process.stderr.write("Informe uma origem: --from-db <url> ou --ids <arquivo>.\n");
  process.exit(1);
}

const config = loadConfig(process.env);
if (fromDb && fromDb === config.DATABASE_URL) {
  process.stderr.write(
    "--from-db precisa ser a cópia de antes da restauração, não o banco atual.\n",
  );
  process.exit(1);
}

const prisma = createPrismaClient(config.DATABASE_URL);
const boss = createQueue({ connectionString: config.DATABASE_URL, role: "api", onError: () => {} });
try {
  let ids: string[];
  if (fromDb) {
    const source = createPrismaClient(fromDb);
    try {
      ids = await deletedUserIdsFromAudit(source);
    } finally {
      await source.$disconnect();
    }
  } else {
    ids = userIdsFromText(readFileSync(idsFile ?? "", "utf8"));
  }
  await boss.start();
  await ensureQueues(boss);
  const report = await reapplyDeletions(
    {
      config,
      prisma,
      boss,
      encryptor: createEncryptor(config),
      storage: createStorageProvider(config),
      provider: createPaymentProvider(config, prisma),
    },
    ids,
    { apply },
  );
  const verb = apply ? "anonimizadas agora" : "seriam anonimizadas (simulação; rode com --apply)";
  process.stdout.write(
    `[reapply-deletions] ${report.checked} ids; ${report.alreadyDeleted} já anonimizadas; ` +
      `${report.missing} não existem neste banco; ${report.reapplied.length} ${verb}.\n`,
  );
  for (const id of report.reapplied) process.stdout.write(`  ${id}\n`);
  if (report.creatorsWithBalance.length > 0) {
    process.stdout.write(
      `[reapply-deletions] conferir o financeiro destes criadores (saldo no banco restaurado):\n`,
    );
    for (const id of report.creatorsWithBalance) process.stdout.write(`  ${id}\n`);
  }
} finally {
  await boss.stop({ graceful: false }).catch(() => undefined);
  await prisma.$disconnect();
}
