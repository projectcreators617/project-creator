/**
 * Ledger de partidas dobradas (§10.5). Convenção: lançamento positivo = débito, negativo =
 * crédito; os lançamentos de cada transação somam zero. O banco confere isso no COMMIT
 * (gatilhos da migration 20261206210000) e bloqueia qualquer alteração: correção é estorno.
 *
 * Contas (§10.5):
 * - provider_clearing: valor bruto a receber do provedor;
 * - provider_fees: taxas retidas pelo provedor (pagas pelo criador, D31);
 * - platform_revenue: comissão da plataforma (D30);
 * - creator_pending / creator_available / creator_paid_out: saldo do criador em cada fase;
 * - refunds / chargebacks: estornos (Fase 3, T7).
 *
 * Toda função de escrita recebe a transação do Prisma: o fato que gerou o dinheiro
 * (pagamento, repasse) e os lançamentos são gravados juntos ou nada é gravado.
 */
import { assertCents, breakdownTransaction, type TransactionBreakdown } from "@pc/contracts";
import type { LedgerAccountType, LedgerTransactionKind, Prisma } from "@pc/db";
import type { Db } from "../../shared/db.js";
import { resolveCommission } from "../commission/commission.service.js";

/** Erro de programação ao montar lançamentos (nunca resposta para o usuário). */
export class LedgerError extends Error {
  override name = "LedgerError";
}

type PlatformAccountType = Exclude<
  LedgerAccountType,
  "CREATOR_PENDING" | "CREATOR_AVAILABLE" | "CREATOR_PAID_OUT"
>;
type CreatorAccountType = Extract<
  LedgerAccountType,
  "CREATOR_PENDING" | "CREATOR_AVAILABLE" | "CREATOR_PAID_OUT"
>;

export type LedgerAccountRef =
  { type: PlatformAccountType } | { type: CreatorAccountType; creatorId: string };

export interface LedgerLine {
  account: LedgerAccountRef;
  amountCents: number;
}

/** Maior valor de uma coluna INTEGER do PostgreSQL. */
const MAX_ENTRY_CENTS = 2_147_483_647;

export function accountCode(ref: LedgerAccountRef): string {
  const base = ref.type.toLowerCase();
  return "creatorId" in ref ? `${base}:${ref.creatorId}` : base;
}

/** Trava curta (até o fim da transação de banco) para um texto: conta ou chave. */
async function lock(tx: Prisma.TransactionClient, name: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${name}, 0))`;
}

async function ensureAccount(tx: Prisma.TransactionClient, ref: LedgerAccountRef) {
  const code = accountCode(ref);
  const found = await tx.ledgerAccount.findUnique({ where: { code }, select: { id: true } });
  if (found) return found;
  // Duas transações criando a mesma conta: a segunda espera e encontra a da primeira.
  await lock(tx, `ledger-account:${code}`);
  return tx.ledgerAccount.upsert({
    where: { code },
    create: { code, type: ref.type, creatorId: "creatorId" in ref ? ref.creatorId : null },
    update: {},
    select: { id: true },
  });
}

function assertBalanced(entries: { amountCents: number }[]) {
  if (entries.length < 2) throw new LedgerError("Transação precisa de ao menos dois lançamentos.");
  let sum = 0;
  for (const entry of entries) {
    assertCents(entry.amountCents, "lançamento");
    if (entry.amountCents === 0) throw new LedgerError("Lançamento não pode ser zero.");
    if (Math.abs(entry.amountCents) > MAX_ENTRY_CENTS) {
      throw new LedgerError("Lançamento acima do limite da coluna.");
    }
    sum += entry.amountCents;
  }
  if (sum !== 0) throw new LedgerError(`Lançamentos somam ${sum}; devem somar zero.`);
}

interface TransactionHeader {
  kind: LedgerTransactionKind;
  idempotencyKey: string;
  description: string;
  occurredAt: Date;
  reversesId?: string;
}

export interface PostedTransaction {
  id: string;
  /** false quando a chave de idempotência já existia: nada novo foi gravado. */
  created: boolean;
}

/**
 * Grava a transação, a menos que a chave já exista (repetição da mesma operação, §10.8).
 * A trava por chave faz duas tentativas simultâneas esperarem uma pela outra.
 */
async function insertTransaction(
  tx: Prisma.TransactionClient,
  header: TransactionHeader,
  entries: { accountId: string; amountCents: number }[],
): Promise<PostedTransaction> {
  assertBalanced(entries);
  await lock(tx, `ledger-key:${header.idempotencyKey}`);
  const existing = await tx.ledgerTransaction.findUnique({
    where: { idempotencyKey: header.idempotencyKey },
    select: { id: true, kind: true, reversesId: true },
  });
  if (existing) {
    if (existing.kind !== header.kind || existing.reversesId !== (header.reversesId ?? null)) {
      throw new LedgerError(`Chave ${header.idempotencyKey} já usada em outra operação.`);
    }
    return { id: existing.id, created: false };
  }
  const created = await tx.ledgerTransaction.create({
    data: {
      kind: header.kind,
      idempotencyKey: header.idempotencyKey,
      description: header.description,
      occurredAt: header.occurredAt,
      reversesId: header.reversesId ?? null,
      entries: { create: entries },
    },
    select: { id: true },
  });
  return { id: created.id, created: true };
}

async function resolveLines(tx: Prisma.TransactionClient, lines: LedgerLine[]) {
  const entries: { accountId: string; amountCents: number }[] = [];
  for (const line of lines) {
    const account = await ensureAccount(tx, line.account);
    entries.push({ accountId: account.id, amountCents: line.amountCents });
  }
  return entries;
}

export interface CapturedPayment extends PostedTransaction {
  breakdown: TransactionBreakdown;
  commissionRuleId: string;
}

/**
 * Pagamento confirmado (§10.6): divide o bruto entre taxa do provedor (valor real informado
 * por ele), comissão vigente na data do pagamento e líquido do criador (D31, D32), grava a
 * divisão e os lançamentos. O líquido entra como saldo pendente (D33).
 */
export async function recordPaymentCapture(
  tx: Prisma.TransactionClient,
  input: {
    idempotencyKey: string;
    description: string;
    creatorId: string;
    grossCents: number;
    providerFeeCents: number;
    occurredAt: Date;
  },
): Promise<CapturedPayment> {
  // Mesma chave em paralelo: uma grava, as outras esperam e devolvem o que foi gravado.
  await lock(tx, `ledger-key:${input.idempotencyKey}`);
  const existing = await tx.ledgerTransaction.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    select: { revenueSplit: true },
  });
  if (existing?.revenueSplit) {
    const split = existing.revenueSplit;
    if (
      split.creatorId !== input.creatorId ||
      split.grossCents !== input.grossCents ||
      split.providerFeeCents !== input.providerFeeCents
    ) {
      throw new LedgerError(`Chave ${input.idempotencyKey} já usada com outros valores.`);
    }
    return {
      id: split.transactionId,
      created: false,
      commissionRuleId: split.commissionRuleId,
      breakdown: {
        gross: split.grossCents,
        providerFee: split.providerFeeCents,
        commissionBasisPoints: split.commissionBasisPoints,
        commission: split.commissionCents,
        creatorNet: split.creatorNetCents,
      },
    };
  }

  const commission = await resolveCommission(tx, input.creatorId, input.occurredAt);
  const breakdown = breakdownTransaction({
    gross: input.grossCents,
    providerFee: input.providerFeeCents,
    commissionBasisPoints: commission.basisPoints,
  });
  const allLines: LedgerLine[] = [
    { account: { type: "PROVIDER_CLEARING" }, amountCents: breakdown.gross },
    { account: { type: "PROVIDER_FEES" }, amountCents: -breakdown.providerFee },
    { account: { type: "PLATFORM_REVENUE" }, amountCents: -breakdown.commission },
    {
      account: { type: "CREATOR_PENDING", creatorId: input.creatorId },
      amountCents: -breakdown.creatorNet,
    },
  ];
  // Taxa ou comissão zero não viram lançamento (lançamento nunca é zero).
  const lines = allLines.filter((line) => line.amountCents !== 0);

  const posted = await insertTransaction(
    tx,
    {
      kind: "PAYMENT_CAPTURED",
      idempotencyKey: input.idempotencyKey,
      description: input.description,
      occurredAt: input.occurredAt,
    },
    await resolveLines(tx, lines),
  );
  if (posted.created) {
    await tx.revenueSplit.create({
      data: {
        transactionId: posted.id,
        creatorId: input.creatorId,
        grossCents: breakdown.gross,
        providerFeeCents: breakdown.providerFee,
        commissionBasisPoints: breakdown.commissionBasisPoints,
        commissionCents: breakdown.commission,
        creatorNetCents: breakdown.creatorNet,
        commissionRuleId: commission.ruleId,
      },
    });
  }
  return { ...posted, breakdown, commissionRuleId: commission.ruleId };
}

/**
 * Estorno (§10.5: correção é estorno): espelha todos os lançamentos do original com o sinal
 * invertido. Cada transação só pode ser estornada uma vez (unicidade de `reversesId`).
 */
export async function reverseTransaction(
  tx: Prisma.TransactionClient,
  input: { transactionId: string; idempotencyKey: string; description: string; occurredAt: Date },
): Promise<PostedTransaction> {
  const original = await tx.ledgerTransaction.findUnique({
    where: { id: input.transactionId },
    include: { entries: true, reversedBy: { select: { idempotencyKey: true } } },
  });
  if (!original) throw new LedgerError(`Transação ${input.transactionId} não existe.`);
  if (original.kind === "REVERSAL") throw new LedgerError("Estorno não se estorna.");
  if (original.reversedBy && original.reversedBy.idempotencyKey !== input.idempotencyKey) {
    throw new LedgerError(`Transação ${original.id} já foi estornada.`);
  }
  return insertTransaction(
    tx,
    {
      kind: "REVERSAL",
      idempotencyKey: input.idempotencyKey,
      description: input.description,
      occurredAt: input.occurredAt,
      reversesId: original.id,
    },
    original.entries.map((entry) => ({
      accountId: entry.accountId,
      amountCents: -entry.amountCents,
    })),
  );
}

/**
 * Dinheiro de um pagamento que volta (reembolso) ou é retirado pelo provedor (contestação):
 * desfaz a divisão gravada na captura, parte por parte, e lança o bruto na conta `refunds` ou
 * `chargebacks`. O líquido sai do saldo pendente do criador ou, se já foi liberado, do
 * disponível; ambos podem ficar negativos (D38) e se compensam com os próximos ganhos. A taxa volta junto: no simulador o provedor a
 * devolve; com o provedor real, isso segue a regra dele (D39).
 */
export async function recordPaymentReturn(
  tx: Prisma.TransactionClient,
  input: {
    kind: "REFUND" | "CHARGEBACK";
    captureTransactionId: string;
    /** O líquido já passou para o disponível (liberação D33). */
    released: boolean;
    idempotencyKey: string;
    description: string;
    occurredAt: Date;
  },
): Promise<PostedTransaction> {
  const split = await tx.revenueSplit.findUnique({
    where: { transactionId: input.captureTransactionId },
  });
  if (!split) throw new LedgerError(`Captura ${input.captureTransactionId} sem divisão gravada.`);
  const lines: LedgerLine[] = [
    {
      account: { type: input.kind === "REFUND" ? "REFUNDS" : "CHARGEBACKS" },
      amountCents: -split.grossCents,
    },
    { account: { type: "PROVIDER_FEES" }, amountCents: split.providerFeeCents },
    { account: { type: "PLATFORM_REVENUE" }, amountCents: split.commissionCents },
    {
      account: {
        type: input.released ? "CREATOR_AVAILABLE" : "CREATOR_PENDING",
        creatorId: split.creatorId,
      },
      amountCents: split.creatorNetCents,
    },
  ];
  return insertTransaction(
    tx,
    {
      kind: input.kind,
      idempotencyKey: input.idempotencyKey,
      description: input.description,
      occurredAt: input.occurredAt,
    },
    await resolveLines(
      tx,
      lines.filter((line) => line.amountCents !== 0),
    ),
  );
}

/**
 * Fim do prazo D33: o líquido de um pagamento passa de pendente para disponível. Chave
 * `payment:{id}:release`: repetir não libera duas vezes.
 */
export async function recordBalanceRelease(
  tx: Prisma.TransactionClient,
  input: { paymentId: string; captureTransactionId: string; occurredAt: Date },
): Promise<PostedTransaction> {
  const split = await tx.revenueSplit.findUnique({
    where: { transactionId: input.captureTransactionId },
  });
  if (!split) throw new LedgerError(`Captura ${input.captureTransactionId} sem divisão gravada.`);
  if (split.creatorNetCents <= 0) {
    throw new LedgerError(`Pagamento ${input.paymentId} sem líquido para liberar.`);
  }
  const lines: LedgerLine[] = [
    {
      account: { type: "CREATOR_PENDING", creatorId: split.creatorId },
      amountCents: split.creatorNetCents,
    },
    {
      account: { type: "CREATOR_AVAILABLE", creatorId: split.creatorId },
      amountCents: -split.creatorNetCents,
    },
  ];
  return insertTransaction(
    tx,
    {
      kind: "BALANCE_RELEASE",
      idempotencyKey: `payment:${input.paymentId}:release`,
      description: `Saldo liberado do pagamento ${input.paymentId}`,
      occurredAt: input.occurredAt,
    },
    await resolveLines(tx, lines),
  );
}

/**
 * Repasse (§10.7). No pedido, o valor sai do disponível e fica em `creator_paid_out`, que
 * guarda o que o criador tem "em repasse"; pago, sai de lá e da conta no provedor
 * (`provider_clearing`). Recusado ou com falha, a reserva é estornada e volta ao disponível.
 * O total já repassado vem dos repasses pagos.
 */
export async function recordPayoutReserve(
  tx: Prisma.TransactionClient,
  input: { payoutId: string; creatorId: string; amountCents: number; occurredAt: Date },
): Promise<PostedTransaction> {
  const lines: LedgerLine[] = [
    {
      account: { type: "CREATOR_AVAILABLE", creatorId: input.creatorId },
      amountCents: input.amountCents,
    },
    {
      account: { type: "CREATOR_PAID_OUT", creatorId: input.creatorId },
      amountCents: -input.amountCents,
    },
  ];
  return insertTransaction(
    tx,
    {
      kind: "PAYOUT_RESERVE",
      idempotencyKey: `payout:${input.payoutId}:reserve`,
      description: `Repasse ${input.payoutId} pedido`,
      occurredAt: input.occurredAt,
    },
    await resolveLines(tx, lines),
  );
}

export async function recordPayoutSettle(
  tx: Prisma.TransactionClient,
  input: { payoutId: string; creatorId: string; amountCents: number; occurredAt: Date },
): Promise<PostedTransaction> {
  const lines: LedgerLine[] = [
    {
      account: { type: "CREATOR_PAID_OUT", creatorId: input.creatorId },
      amountCents: input.amountCents,
    },
    { account: { type: "PROVIDER_CLEARING" }, amountCents: -input.amountCents },
  ];
  return insertTransaction(
    tx,
    {
      kind: "PAYOUT_SETTLE",
      idempotencyKey: `payout:${input.payoutId}:settle`,
      description: `Repasse ${input.payoutId} pago`,
      occurredAt: input.occurredAt,
    },
    await resolveLines(tx, lines),
  );
}

// --- Leitura ------------------------------------------------------------------------------

/** Soma dos lançamentos de uma conta (débito positivo). Conta inexistente vale zero. */
export async function accountBalance(db: Db, ref: LedgerAccountRef): Promise<number> {
  const result = await db.ledgerEntry.aggregate({
    where: { account: { code: accountCode(ref) } },
    _sum: { amountCents: true },
  });
  return result._sum.amountCents ?? 0;
}

export interface CreatorLedgerBalances {
  pendingCents: number;
  availableCents: number;
  /** Reservado em repasses ainda não pagos. */
  inPayoutCents: number;
}

/** Saldos do criador, derivados do ledger (contas de crédito: o sinal é invertido). */
export async function creatorLedgerBalances(
  db: Db,
  creatorId: string,
): Promise<CreatorLedgerBalances> {
  const [pending, available, paidOut] = await Promise.all([
    accountBalance(db, { type: "CREATOR_PENDING", creatorId }),
    accountBalance(db, { type: "CREATOR_AVAILABLE", creatorId }),
    accountBalance(db, { type: "CREATOR_PAID_OUT", creatorId }),
  ]);
  // Contas de crédito: saldo é o oposto da soma (sem produzir -0).
  const credit = (sum: number) => (sum === 0 ? 0 : -sum);
  return {
    pendingCents: credit(pending),
    availableCents: credit(available),
    inPayoutCents: credit(paidOut),
  };
}

export interface LedgerInvariant {
  /** Soma de todos os lançamentos: precisa ser zero (§10.5). */
  totalCents: bigint;
  /** Transações cujos lançamentos não somam zero: precisa ser zero. */
  unbalancedTransactions: number;
}

export async function checkLedgerInvariant(db: Db): Promise<LedgerInvariant> {
  const [row] = await db.$queryRaw<{ total: bigint; unbalanced: bigint }[]>`
    SELECT
      (SELECT coalesce(sum("amountCents"), 0)::bigint FROM "LedgerEntry") AS total,
      (SELECT count(*) FROM (
        SELECT "transactionId" FROM "LedgerEntry"
        GROUP BY "transactionId" HAVING sum("amountCents") <> 0
      ) AS t)::bigint AS unbalanced`;
  return { totalCents: row?.total ?? 0n, unbalancedTransactions: Number(row?.unbalanced ?? 0n) };
}
