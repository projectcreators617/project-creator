/**
 * Reaplica exclusões de conta depois de restaurar um backup (docs/runbooks/restaurar-backup.md).
 * O backup é de antes: contas excluídas depois dele voltam com os dados pessoais. A lista de
 * quem foi excluído vem de fora do banco restaurado (cópia do banco anterior ou os logs).
 * Só anonimiza quem ainda não está anonimizado; sem `apply`, só mostra o que faria.
 */
import type { PrismaClient } from "@pc/db";
import { creatorLedgerBalances } from "../ledger/ledger.service.js";
import { anonymizeAccount, type AccountDeletionDeps } from "./account-deletion.service.js";

export interface ReapplyReport {
  /** Ids recebidos (sem repetição). */
  checked: number;
  /** Já anonimizados no banco restaurado: nada a fazer. */
  alreadyDeleted: number;
  /** Não existem no banco restaurado (contas criadas depois do backup). */
  missing: number;
  /** Anonimizados agora (ou que seriam, na simulação). */
  reapplied: string[];
  /** Criadores com saldo no banco restaurado: conferir o financeiro à mão. */
  creatorsWithBalance: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ids de usuário num texto (um por linha, ou dentro de linhas de log). */
export function userIdsFromText(text: string): string[] {
  const ids = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const match =
      /"userId"\s*:\s*"([0-9a-f-]{36})"/i.exec(line) ?? /^\s*([0-9a-f-]{36})\s*$/i.exec(line);
    if (match?.[1] && UUID.test(match[1])) ids.add(match[1].toLowerCase());
  }
  return [...ids];
}

/** Ids excluídos segundo a auditoria de outro banco (ex.: o banco de antes da restauração). */
export async function deletedUserIdsFromAudit(source: PrismaClient): Promise<string[]> {
  const rows = await source.auditLog.findMany({
    where: {
      action: { in: ["privacy.account.deleted", "privacy.account.deletion_reapplied"] },
      resourceType: "User",
    },
    select: { resourceId: true },
  });
  return [...new Set(rows.flatMap((row) => (row.resourceId ? [row.resourceId] : [])))];
}

export async function reapplyDeletions(
  deps: AccountDeletionDeps,
  userIds: string[],
  options: { apply: boolean; now?: Date },
): Promise<ReapplyReport> {
  const ids = [...new Set(userIds.map((id) => id.toLowerCase()))].filter((id) => UUID.test(id));
  const report: ReapplyReport = {
    checked: ids.length,
    alreadyDeleted: 0,
    missing: 0,
    reapplied: [],
    creatorsWithBalance: [],
  };
  const now = options.now ?? new Date();
  for (const id of ids) {
    const user = await deps.prisma.user.findUnique({
      where: { id },
      select: { id: true, deletedAt: true, creatorProfile: { select: { id: true } } },
    });
    if (!user) {
      report.missing += 1;
      continue;
    }
    if (user.deletedAt) {
      report.alreadyDeleted += 1;
      continue;
    }
    if (user.creatorProfile) {
      const balances = await creatorLedgerBalances(deps.prisma, user.creatorProfile.id);
      if (balances.pendingCents > 0 || balances.availableCents > 0) {
        report.creatorsWithBalance.push(id);
      }
    }
    if (options.apply) {
      await anonymizeAccount(deps, id, {
        now,
        actor: "SYSTEM",
        meta: { ipAddress: null, userAgent: null, requestId: null },
      });
    }
    report.reapplied.push(id);
  }
  return report;
}
