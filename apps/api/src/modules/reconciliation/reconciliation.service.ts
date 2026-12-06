/**
 * Conciliação (§10.9): compara o que o provedor diz das cobranças alteradas na janela com o
 * que a plataforma registrou. Aviso que não chegou é corrigido aplicando o estado do
 * provedor (a mesma regra dos avisos: nunca volta estado). O que não fecha vira item na
 * fila da administração, uma vez só por divergência. Por fim, confere a soma do ledger.
 */
import type { PrismaClient, ReconciliationIssueStatus } from "@pc/db";
import type { ReconciliationIssue } from "@pc/contracts";
import type { PaymentProvider } from "../../providers/payments/index.js";
import type { RequestMeta } from "../../shared/db.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { checkLedgerInvariant } from "../ledger/ledger.service.js";
import { STATUS_FROM_PROVIDER } from "../payments/payment-state.js";
import { applyChargeUpdate } from "../payments/payments.service.js";
import { openIssue } from "./reconciliation-issues.js";

export interface ReconciliationDeps {
  prisma: PrismaClient;
  provider: PaymentProvider;
}

export interface ReconciliationReport {
  checked: number;
  /** Cobranças corrigidas com o estado do provedor (aviso perdido ou atrasado). */
  fixed: number;
  /** Itens novos na fila da administração. */
  issues: number;
}

const HOUR_MS = 3_600_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Janela padrão: dois dias, para a rodada diária se sobrepor à anterior. */
export async function runReconciliation(
  deps: ReconciliationDeps,
  now = new Date(),
  windowHours = 48,
): Promise<ReconciliationReport> {
  const report: ReconciliationReport = { checked: 0, fixed: 0, issues: 0 };
  const count = (created: boolean) => {
    if (created) report.issues += 1;
  };
  const charges = await deps.provider.listCharges({
    from: new Date(now.getTime() - windowHours * HOUR_MS),
    to: now,
  });

  for (const charge of charges) {
    report.checked += 1;
    const payment = UUID.test(charge.reference)
      ? await deps.prisma.payment.findUnique({ where: { id: charge.reference } })
      : null;
    if (
      !payment ||
      payment.provider !== deps.provider.name ||
      (payment.providerChargeId !== null && payment.providerChargeId !== charge.id)
    ) {
      count(
        await openIssue(deps.prisma, {
          kind: "UNKNOWN_CHARGE",
          dedupeKey: `unknown:${deps.provider.name}:${charge.id}`,
          providerChargeId: charge.id,
          details: { providerStatus: charge.status, providerAmountCents: charge.amountCents },
        }),
      );
      continue;
    }
    if (charge.amountCents !== payment.amountCents) {
      count(
        await openIssue(deps.prisma, {
          kind: "AMOUNT_MISMATCH",
          dedupeKey: `amount:${deps.provider.name}:${charge.id}`,
          paymentId: payment.id,
          providerChargeId: charge.id,
          details: { providerAmountCents: charge.amountCents, ourAmountCents: payment.amountCents },
        }),
      );
      continue;
    }
    const expected = STATUS_FROM_PROVIDER[charge.status];
    if (payment.status === expected) continue;

    const outcome = await deps.prisma.$transaction((tx) =>
      applyChargeUpdate(tx, {
        provider: deps.provider.name,
        charge,
        occurredAt: charge.updatedAt,
        source: "provider_query",
      }),
    );
    if (outcome.kind === "applied" && outcome.to === expected) {
      report.fixed += 1;
      continue;
    }
    count(
      await openIssue(deps.prisma, {
        kind: "STATUS_MISMATCH",
        dedupeKey: `status:${deps.provider.name}:${charge.id}:${charge.status}:${payment.status}`,
        paymentId: payment.id,
        providerChargeId: charge.id,
        details: {
          providerStatus: charge.status,
          ourStatus: payment.status,
          note: outcome.kind === "ignored" ? outcome.reason : null,
        },
      }),
    );
  }

  const invariant = await checkLedgerInvariant(deps.prisma);
  if (invariant.totalCents !== 0n || invariant.unbalancedTransactions > 0) {
    count(
      await openIssue(deps.prisma, {
        kind: "LEDGER_UNBALANCED",
        dedupeKey: `ledger:${now.toISOString().slice(0, 10)}`,
        details: {
          totalCents: invariant.totalCents.toString(),
          unbalancedTransactions: invariant.unbalancedTransactions,
        },
      }),
    );
  }
  return report;
}

// --- Administração -------------------------------------------------------------------------

type DetailValue = string | number | boolean | null;

function plainDetails(value: unknown): Record<string, DetailValue> {
  const out: Record<string, DetailValue> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, item] of Object.entries(value)) {
    if (
      item === null ||
      typeof item === "string" ||
      typeof item === "number" ||
      typeof item === "boolean"
    ) {
      out[key] = item;
    }
  }
  return out;
}

export async function listIssues(
  prisma: PrismaClient,
  status: ReconciliationIssueStatus,
): Promise<ReconciliationIssue[]> {
  const rows = await prisma.reconciliationIssue.findMany({
    where: { status },
    orderBy: [{ createdAt: status === "OPEN" ? "asc" : "desc" }, { id: "asc" }],
    take: 200,
    include: { resolvedBy: { select: { displayName: true } } },
  });
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    paymentId: row.paymentId,
    providerChargeId: row.providerChargeId,
    details: plainDetails(row.details),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolutionNote: row.resolutionNote,
    resolvedBy: row.resolvedBy?.displayName ?? null,
  }));
}

/** Resolver é decisão registrada: quem, quando e por quê (nota obrigatória). */
export async function resolveIssue(
  prisma: PrismaClient,
  auth: AuthContext,
  issueId: string,
  note: string,
  meta: RequestMeta,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "ReconciliationIssue" WHERE "id" = ${issueId}::uuid FOR UPDATE`;
    const issue = await tx.reconciliationIssue.findUnique({
      where: { id: issueId },
      select: { status: true, kind: true },
    });
    if (!issue) throw new NotFoundError();
    if (issue.status === "RESOLVED") throw new ConflictError("Esta divergência já foi resolvida.");
    await tx.reconciliationIssue.update({
      where: { id: issueId },
      data: {
        status: "RESOLVED",
        resolvedAt: new Date(),
        resolvedByUserId: auth.userId,
        resolutionNote: note,
      },
    });
    await recordAudit(
      tx,
      {
        action: "reconciliation.resolved",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "ReconciliationIssue",
        resourceId: issueId,
        before: { status: "OPEN" },
        after: { status: "RESOLVED", kind: issue.kind, note },
      },
      meta,
    );
  });
}
