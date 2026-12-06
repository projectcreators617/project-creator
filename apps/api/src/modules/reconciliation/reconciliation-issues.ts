/**
 * Fila de divergências para a administração (§10.9). Abrir é idempotente: a mesma
 * divergência encontrada de novo (mesma `dedupeKey`) não vira outro item.
 */
import type { Prisma, ReconciliationIssueKind } from "@pc/db";
import type { Db } from "../../shared/db.js";

export interface IssueInput {
  kind: ReconciliationIssueKind;
  dedupeKey: string;
  paymentId?: string | null;
  providerChargeId?: string | null;
  /** O que foi encontrado. Sem dado pessoal: ids, valores e estados. */
  details: Prisma.InputJsonObject;
}

/** Devolve true quando o item é novo. */
export async function openIssue(db: Db, input: IssueInput): Promise<boolean> {
  const result = await db.reconciliationIssue.createMany({
    data: [
      {
        kind: input.kind,
        dedupeKey: input.dedupeKey,
        paymentId: input.paymentId ?? null,
        providerChargeId: input.providerChargeId ?? null,
        details: input.details,
      },
    ],
    skipDuplicates: true,
  });
  return result.count > 0;
}
