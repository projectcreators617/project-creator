import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { creatorSession, prisma, setupAuthHarness } from "../../test/auth-harness.js";
import {
  accountBalance,
  checkLedgerInvariant,
  creatorLedgerBalances,
  LedgerError,
  recordPaymentCapture,
  reverseTransaction,
} from "./ledger.service.js";

setupAuthHarness();

/**
 * Momento no passado. Regras criadas pelos testes em paralelo usam "agora", então a regra
 * vigente numa data passada já está gravada e não muda durante o teste.
 */
function ago(minutes: number) {
  return new Date(Date.now() - minutes * 60_000);
}

async function globalAt(at: Date) {
  return prisma.commissionRule.findFirstOrThrow({
    where: { scope: "GLOBAL", effectiveFrom: { lte: at } },
    orderBy: [{ effectiveFrom: "desc" }, { id: "desc" }],
  });
}

function key(label: string) {
  return `test:${label}:${randomUUID()}`;
}

async function override(creatorId: string, basisPoints: number | null, at: Date) {
  await prisma.commissionRule.create({
    data: { scope: "CREATOR", creatorId, basisPoints, reason: "teste", effectiveFrom: at },
  });
}

function capture(
  creatorId: string,
  overrides: Partial<Parameters<typeof recordPaymentCapture>[1]> = {},
) {
  return prisma.$transaction((tx) =>
    recordPaymentCapture(tx, {
      idempotencyKey: key("pagamento"),
      description: "Assinatura de teste",
      creatorId,
      grossCents: 1990,
      providerFeeCents: 100,
      occurredAt: ago(1),
      ...overrides,
    }),
  );
}

describe("pagamento confirmado no ledger (§10.6)", () => {
  it("divide bruto, taxa, comissão (15%, para baixo) e líquido, somando zero", async () => {
    const creator = await creatorSession();
    await override(creator.creatorId, 1500, ago(10));
    const result = await capture(creator.creatorId);
    expect(result.created).toBe(true);
    // 15% de 1990 = 298,5 → 298 (D32); líquido = 1990 − 100 − 298 = 1592 (D31).
    expect(result.breakdown).toEqual({
      gross: 1990,
      providerFee: 100,
      commissionBasisPoints: 1500,
      commission: 298,
      creatorNet: 1592,
    });

    const transaction = await prisma.ledgerTransaction.findUniqueOrThrow({
      where: { id: result.id },
      include: { entries: { include: { account: true } }, revenueSplit: true },
    });
    const byCode = Object.fromEntries(
      transaction.entries.map((entry) => [entry.account.code, entry.amountCents]),
    );
    expect(byCode).toEqual({
      provider_clearing: 1990,
      provider_fees: -100,
      platform_revenue: -298,
      [`creator_pending:${creator.creatorId}`]: -1592,
    });
    expect(transaction.revenueSplit).toMatchObject({
      creatorId: creator.creatorId,
      grossCents: 1990,
      providerFeeCents: 100,
      commissionBasisPoints: 1500,
      commissionCents: 298,
      creatorNetCents: 1592,
      commissionRuleId: result.commissionRuleId,
    });
    expect(await creatorLedgerBalances(prisma, creator.creatorId)).toEqual({
      pendingCents: 1592,
      availableCents: 0,
      inPayoutCents: 0,
    });
  });

  it("usa a comissão do criador vigente na data do pagamento, não a de hoje", async () => {
    const creator = await creatorSession();
    await override(creator.creatorId, 1000, ago(3));
    await override(creator.creatorId, 2000, ago(2));
    await override(creator.creatorId, null, ago(1.5));

    const first = await capture(creator.creatorId, {
      grossCents: 1000,
      providerFeeCents: 0,
      occurredAt: ago(2.5),
    });
    expect(first.breakdown).toMatchObject({ commissionBasisPoints: 1000, commission: 100 });
    const second = await capture(creator.creatorId, {
      grossCents: 1000,
      providerFeeCents: 0,
      occurredAt: ago(1.75),
    });
    expect(second.breakdown).toMatchObject({ commissionBasisPoints: 2000, commission: 200 });
    // Taxa zero não vira lançamento: três linhas.
    expect(await prisma.ledgerEntry.count({ where: { transactionId: second.id } })).toBe(3);

    // Depois que a exceção foi removida, vale a global vigente na data do pagamento.
    const occurredAt = ago(1);
    const afterClear = await capture(creator.creatorId, {
      grossCents: 1000,
      providerFeeCents: 0,
      occurredAt,
    });
    const global = await globalAt(occurredAt);
    expect(afterClear.commissionRuleId).toBe(global.id);
    expect(afterClear.breakdown.commissionBasisPoints).toBe(global.basisPoints);
  });

  it("comissão de 0% e de 100% funcionam sem lançamento zero", async () => {
    const free = await creatorSession();
    await override(free.creatorId, 0, ago(10));
    const zero = await capture(free.creatorId);
    expect(zero.breakdown).toMatchObject({ commission: 0, creatorNet: 1890 });

    const all = await creatorSession();
    await override(all.creatorId, 10_000, ago(10));
    const full = await capture(all.creatorId, { providerFeeCents: 0 });
    expect(full.breakdown).toMatchObject({ commission: 1990, creatorNet: 0 });
    expect(await creatorLedgerBalances(prisma, all.creatorId)).toMatchObject({ pendingCents: 0 });
  });

  it("taxa maior que o que sobra para o criador é recusada, sem gravar nada", async () => {
    const creator = await creatorSession();
    const idempotencyKey = key("taxa-alta");
    await expect(
      capture(creator.creatorId, { grossCents: 500, providerFeeCents: 450, idempotencyKey }),
    ).rejects.toThrow();
    expect(await prisma.ledgerTransaction.count({ where: { idempotencyKey } })).toBe(0);
  });

  it("é idempotente: repetir a mesma chave não duplica, mesmo em paralelo", async () => {
    const creator = await creatorSession();
    await override(creator.creatorId, 1500, ago(10));
    const idempotencyKey = key("repetido");
    const results = await Promise.all(
      Array.from({ length: 5 }, () => capture(creator.creatorId, { idempotencyKey })),
    );
    expect(new Set(results.map((result) => result.id)).size).toBe(1);
    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(await creatorLedgerBalances(prisma, creator.creatorId)).toMatchObject({
      pendingCents: 1592,
    });

    // Mesma chave com outros valores é erro de programação, nunca um segundo pagamento.
    await expect(
      capture(creator.creatorId, { idempotencyKey, grossCents: 2990 }),
    ).rejects.toBeInstanceOf(LedgerError);
  });
});

describe("estorno", () => {
  it("espelha os lançamentos, zera o saldo e só acontece uma vez", async () => {
    const creator = await creatorSession();
    const payment = await capture(creator.creatorId);
    const reversalKey = key("estorno");
    const reverse = (idempotencyKey: string) =>
      prisma.$transaction((tx) =>
        reverseTransaction(tx, {
          transactionId: payment.id,
          idempotencyKey,
          description: "Estorno de teste",
          occurredAt: new Date(),
        }),
      );
    const reversal = await reverse(reversalKey);
    expect(reversal.created).toBe(true);
    expect(await creatorLedgerBalances(prisma, creator.creatorId)).toMatchObject({
      pendingCents: 0,
    });

    // Repetir a mesma operação devolve o mesmo estorno; outra operação é recusada.
    expect(await reverse(reversalKey)).toEqual({ id: reversal.id, created: false });
    await expect(reverse(key("outro"))).rejects.toBeInstanceOf(LedgerError);
    await expect(
      prisma.$transaction((tx) =>
        reverseTransaction(tx, {
          transactionId: reversal.id,
          idempotencyKey: key("estorno-do-estorno"),
          description: "não pode",
          occurredAt: new Date(),
        }),
      ),
    ).rejects.toBeInstanceOf(LedgerError);
  });
});

describe("invariante do ledger (§10.5)", () => {
  it("a soma de todos os lançamentos é zero e nenhuma transação fica desequilibrada", async () => {
    const creator = await creatorSession();
    await capture(creator.creatorId);
    const invariant = await checkLedgerInvariant(prisma);
    expect(invariant).toEqual({ totalCents: 0n, unbalancedTransactions: 0 });
    // A conta da plataforma acumula comissões como crédito (negativo).
    expect(await accountBalance(prisma, { type: "PLATFORM_REVENUE" })).toBeLessThan(0);
  });
});
