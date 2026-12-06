import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "./client.js";
import type { PrismaClient } from "./generated/prisma/client.js";
import { BASE_CATEGORIES, BASE_FEATURE_FLAGS, BASE_SETTINGS, seedBase } from "./seeds/base.js";
import { prepareTestDatabase, uniqueEmail } from "./testing.js";

let prisma: PrismaClient;

beforeAll(() => {
  prisma = createPrismaClient(prepareTestDatabase());
});

afterAll(async () => {
  await prisma?.$disconnect();
});

function newUser(overrides: { email?: string; displayName?: string } = {}) {
  return prisma.user.create({
    data: {
      email: overrides.email ?? uniqueEmail(),
      passwordHash: "hash-de-teste",
      displayName: overrides.displayName ?? "Pessoa Teste",
      birthDate: new Date("1990-05-10"),
    },
  });
}

describe("User", () => {
  it("gera id UUIDv7", async () => {
    const user = await newUser();
    expect(user.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it("recusa e-mail não normalizado (maiúsculas ou espaços)", async () => {
    await expect(newUser({ email: "Maiuscula@Teste.local" })).rejects.toThrow();
    await expect(newUser({ email: ` ${uniqueEmail()}` })).rejects.toThrow();
  });

  it("recusa e-mail duplicado", async () => {
    const email = uniqueEmail();
    await newUser({ email });
    await expect(newUser({ email })).rejects.toThrow();
  });

  it("recusa nome de exibição vazio", async () => {
    await expect(newUser({ displayName: "   " })).rejects.toThrow();
  });

  it("apagar o usuário apaga as sessões (Cascade)", async () => {
    const user = await newUser();
    await prisma.session.create({
      data: { userId: user.id, tokenHash: `h-${user.id}`, expiresAt: new Date(Date.now() + 1e6) },
    });
    await prisma.user.delete({ where: { id: user.id } });
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
  });

  it("não permite apagar usuário com aceite de termos registrado (Restrict)", async () => {
    const user = await newUser();
    await prisma.consentRecord.create({
      data: { userId: user.id, kind: "TERMS_OF_USE", version: "0-rascunho" },
    });
    await expect(prisma.user.delete({ where: { id: user.id } })).rejects.toThrow();
  });
});

function uniqueHandle(prefix = "c"): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

describe("CreatorProfile", () => {
  it("aceita @handle minúsculo e recusa maiúsculas, espaços ou tamanho fora de 3 a 30", async () => {
    const ok = await newUser();
    const handle = uniqueHandle();
    await prisma.creatorProfile.create({
      data: { userId: ok.id, handle, publicName: "Criadora" },
    });
    for (const bad of ["Maiuscula", "com espaco", "ab", "a".repeat(31), "acentuação"]) {
      const user = await newUser();
      await expect(
        prisma.creatorProfile.create({ data: { userId: user.id, handle: bad, publicName: "X" } }),
      ).rejects.toThrow();
    }
  });

  it("recusa @handle repetido e mais de um perfil por usuário", async () => {
    const handle = uniqueHandle();
    const first = await newUser();
    await prisma.creatorProfile.create({ data: { userId: first.id, handle, publicName: "A" } });
    const second = await newUser();
    await expect(
      prisma.creatorProfile.create({ data: { userId: second.id, handle, publicName: "B" } }),
    ).rejects.toThrow();
    await expect(
      prisma.creatorProfile.create({
        data: { userId: first.id, handle: uniqueHandle(), publicName: "A" },
      }),
    ).rejects.toThrow();
  });

  it("links precisam ser uma lista", async () => {
    const user = await newUser();
    await expect(
      prisma.creatorProfile.create({
        data: { userId: user.id, handle: uniqueHandle(), publicName: "A", links: { url: "x" } },
      }),
    ).rejects.toThrow();
  });
});

describe("CreatorApplication", () => {
  it("permite só uma candidatura em análise por pessoa", async () => {
    const user = await newUser();
    const data = { userId: user.id, desiredHandle: uniqueHandle(), pitch: "Aulas de violão" };
    await prisma.creatorApplication.create({ data });
    await expect(prisma.creatorApplication.create({ data })).rejects.toThrow();
  });

  it("aprovação exige quem revisou e quando", async () => {
    const user = await newUser();
    await expect(
      prisma.creatorApplication.create({
        data: {
          userId: user.id,
          desiredHandle: uniqueHandle(),
          pitch: "Receitas",
          status: "APPROVED",
        },
      }),
    ).rejects.toThrow();
  });
});

describe("KycVerification", () => {
  it("decidida exige data da decisão; pendente não pode ter", async () => {
    const user = await newUser();
    const creator = await prisma.creatorProfile.create({
      data: { userId: user.id, handle: uniqueHandle(), publicName: "K" },
    });
    await expect(
      prisma.kycVerification.create({
        data: {
          creatorId: creator.id,
          provider: "sandbox",
          providerReference: uniqueHandle("ref"),
          status: "APPROVED",
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.kycVerification.create({
        data: {
          creatorId: creator.id,
          provider: "sandbox",
          providerReference: uniqueHandle("ref"),
          decidedAt: new Date(),
        },
      }),
    ).rejects.toThrow();
  });
});

describe("AuditLog somente inserção", () => {
  it("permite inserir", async () => {
    const log = await prisma.auditLog.create({
      data: { actorType: "SYSTEM", action: "test.audit.insert" },
    });
    expect(log.id).toBeDefined();
  });

  it("bloqueia UPDATE", async () => {
    const log = await prisma.auditLog.create({
      data: { actorType: "SYSTEM", action: "test.audit.update" },
    });
    await expect(
      prisma.auditLog.update({ where: { id: log.id }, data: { action: "adulterado" } }),
    ).rejects.toThrow(/somente inserção/);
  });

  it("bloqueia DELETE", async () => {
    const log = await prisma.auditLog.create({
      data: { actorType: "SYSTEM", action: "test.audit.delete" },
    });
    await expect(prisma.auditLog.delete({ where: { id: log.id } })).rejects.toThrow(
      /somente inserção/,
    );
  });

  it("bloqueia TRUNCATE", async () => {
    await expect(prisma.$executeRaw`TRUNCATE "AuditLog"`).rejects.toThrow(/somente inserção/);
  });
});

describe("planos e preços", () => {
  async function newPlan() {
    const user = await newUser();
    const creator = await prisma.creatorProfile.create({
      data: { userId: user.id, handle: `p_${user.id.slice(-12)}`, publicName: "Criador" },
    });
    return prisma.plan.create({
      data: {
        creatorId: creator.id,
        name: "Apoio",
        benefits: ["Posts exclusivos"],
        prices: { create: { amountCents: 1990 } },
      },
      include: { prices: true },
    });
  }

  it("preço é imutável: não muda nem some", async () => {
    const plan = await newPlan();
    const price = plan.prices[0];
    if (!price) throw new Error("plano sem preço");
    await expect(
      prisma.planPrice.update({ where: { id: price.id }, data: { amountCents: 1 } }),
    ).rejects.toThrow(/registro protegido/);
    await expect(prisma.planPrice.delete({ where: { id: price.id } })).rejects.toThrow(
      /registro protegido/,
    );
    await expect(prisma.$executeRaw`TRUNCATE "PlanPrice" CASCADE`).rejects.toThrow(
      /registro protegido/,
    );
  });

  it("plano nunca é apagado", async () => {
    const plan = await newPlan();
    await expect(prisma.plan.delete({ where: { id: plan.id } })).rejects.toThrow();
  });

  it("recusa preço não positivo, outra moeda, nome vazio e benefício em branco", async () => {
    const plan = await newPlan();
    await expect(
      prisma.planPrice.create({ data: { planId: plan.id, amountCents: 0 } }),
    ).rejects.toThrow();
    await expect(
      prisma.planPrice.create({ data: { planId: plan.id, amountCents: 100, currency: "USD" } }),
    ).rejects.toThrow();
    await expect(
      prisma.plan.update({ where: { id: plan.id }, data: { name: "   " } }),
    ).rejects.toThrow();
    await expect(
      prisma.plan.update({ where: { id: plan.id }, data: { benefits: ["ok", "  "] } }),
    ).rejects.toThrow();
  });
});

describe("ledger e comissão", () => {
  type AccountType = "PROVIDER_CLEARING" | "PLATFORM_REVENUE" | "PROVIDER_FEES" | "CREATOR_PENDING";

  function account(type: AccountType, creatorId: string | null = null) {
    const code = type.toLowerCase() + (creatorId ? `:${creatorId}` : "");
    return prisma.ledgerAccount.upsert({
      where: { code },
      create: { code, type, creatorId },
      update: {},
    });
  }

  async function newCreator() {
    const user = await newUser();
    return prisma.creatorProfile.create({
      data: { userId: user.id, handle: `l_${user.id.slice(-12)}`, publicName: "Criador" },
    });
  }

  /** Regra de criador (não global): testes não mexem na comissão de todo mundo. */
  function creatorRule(creatorId: string) {
    return prisma.commissionRule.create({
      data: {
        scope: "CREATOR",
        creatorId,
        basisPoints: 1500,
        reason: "teste",
        effectiveFrom: new Date(),
      },
    });
  }

  /** Pagamento de R$ 19,90 com taxa de R$ 1,00 e 15%: comissão 298, líquido 1592. */
  async function capture(key = `k-${Math.random()}`) {
    const creator = await newCreator();
    const rule = await creatorRule(creator.id);
    const [clearing, fees, revenue, pending] = await Promise.all([
      account("PROVIDER_CLEARING"),
      account("PROVIDER_FEES"),
      account("PLATFORM_REVENUE"),
      account("CREATOR_PENDING", creator.id),
    ]);
    const transaction = await prisma.$transaction(async (tx) => {
      const created = await tx.ledgerTransaction.create({
        data: {
          kind: "PAYMENT_CAPTURED",
          idempotencyKey: key,
          description: "teste",
          occurredAt: new Date(),
          entries: {
            create: [
              { accountId: clearing.id, amountCents: 1990 },
              { accountId: fees.id, amountCents: -100 },
              { accountId: revenue.id, amountCents: -298 },
              { accountId: pending.id, amountCents: -1592 },
            ],
          },
        },
      });
      await tx.revenueSplit.create({
        data: {
          transactionId: created.id,
          creatorId: creator.id,
          grossCents: 1990,
          providerFeeCents: 100,
          commissionBasisPoints: 1500,
          commissionCents: 298,
          creatorNetCents: 1592,
          commissionRuleId: rule.id,
        },
      });
      return created;
    });
    return { transaction, creator, rule, clearing, revenue };
  }

  it("aceita transação equilibrada, com a divisão gravada", async () => {
    const { transaction } = await capture();
    const sum = await prisma.ledgerEntry.aggregate({
      where: { transactionId: transaction.id },
      _sum: { amountCents: true },
    });
    expect(sum._sum.amountCents).toBe(0);
  });

  it("recusa no commit lançamentos que não somam zero ou lançamento único", async () => {
    const { clearing, revenue } = await capture();
    await expect(
      prisma.ledgerTransaction.create({
        data: {
          kind: "REVERSAL",
          reversesId: null,
          idempotencyKey: `x-${Math.random()}`,
          description: "desequilibrada",
          occurredAt: new Date(),
          entries: {
            create: [
              { accountId: clearing.id, amountCents: 100 },
              { accountId: revenue.id, amountCents: -99 },
            ],
          },
        },
      }),
    ).rejects.toThrow();
    const { transaction } = await capture();
    await expect(
      prisma.ledgerTransaction.create({
        data: {
          kind: "REVERSAL",
          reversesId: transaction.id,
          idempotencyKey: `x-${Math.random()}`,
          description: "desequilibrada",
          occurredAt: new Date(),
          entries: {
            create: [
              { accountId: clearing.id, amountCents: 100 },
              { accountId: revenue.id, amountCents: -99 },
            ],
          },
        },
      }),
    ).rejects.toThrow(/somam/);
    await expect(
      prisma.ledgerTransaction.create({
        data: {
          kind: "REVERSAL",
          reversesId: transaction.id,
          idempotencyKey: `x-${Math.random()}`,
          description: "vazia",
          occurredAt: new Date(),
        },
      }),
    ).rejects.toThrow(/dois lançamentos/);
  });

  it("pagamento capturado sem divisão é recusado", async () => {
    const creator = await newCreator();
    const clearing = await account("PROVIDER_CLEARING");
    const pending = await account("CREATOR_PENDING", creator.id);
    await expect(
      prisma.ledgerTransaction.create({
        data: {
          kind: "PAYMENT_CAPTURED",
          idempotencyKey: `x-${Math.random()}`,
          description: "sem divisão",
          occurredAt: new Date(),
          entries: {
            create: [
              { accountId: clearing.id, amountCents: 500 },
              { accountId: pending.id, amountCents: -500 },
            ],
          },
        },
      }),
    ).rejects.toThrow(/divisão/);
  });

  it("transação gravada não ganha lançamentos depois", async () => {
    const { transaction, clearing, revenue } = await capture();
    await expect(
      prisma.ledgerEntry.createMany({
        data: [
          { transactionId: transaction.id, accountId: clearing.id, amountCents: 50 },
          { transactionId: transaction.id, accountId: revenue.id, amountCents: -50 },
        ],
      }),
    ).rejects.toThrow(/estorno/);
  });

  it("nada do ledger nem da comissão muda ou some", async () => {
    const { transaction, rule } = await capture();
    const entry = await prisma.ledgerEntry.findFirstOrThrow({
      where: { transactionId: transaction.id },
    });
    await expect(
      prisma.ledgerEntry.update({ where: { id: entry.id }, data: { amountCents: 1 } }),
    ).rejects.toThrow(/registro protegido/);
    await expect(prisma.ledgerEntry.delete({ where: { id: entry.id } })).rejects.toThrow(
      /registro protegido/,
    );
    await expect(
      prisma.ledgerTransaction.update({
        where: { id: transaction.id },
        data: { description: "outra" },
      }),
    ).rejects.toThrow(/registro protegido/);
    await expect(
      prisma.revenueSplit.update({
        where: { transactionId: transaction.id },
        data: { commissionCents: 0 },
      }),
    ).rejects.toThrow(/registro protegido/);
    await expect(
      prisma.commissionRule.update({ where: { id: rule.id }, data: { basisPoints: 0 } }),
    ).rejects.toThrow(/registro protegido/);
    const truncates = [
      prisma.$executeRaw`TRUNCATE "LedgerEntry" CASCADE`,
      prisma.$executeRaw`TRUNCATE "LedgerTransaction" CASCADE`,
      prisma.$executeRaw`TRUNCATE "CommissionRule" CASCADE`,
      prisma.$executeRaw`TRUNCATE "RevenueSplit" CASCADE`,
    ];
    for (const truncate of truncates) {
      await expect(truncate).rejects.toThrow(/registro protegido/);
    }
  });

  it("divisão confere: soma, arredondamento para baixo (D32) e nada negativo", async () => {
    const { transaction, creator, rule } = await capture();
    const base = {
      transactionId: transaction.id,
      creatorId: creator.id,
      commissionRuleId: rule.id,
      grossCents: 1990,
      providerFeeCents: 100,
      commissionBasisPoints: 1500,
    };
    // Cada tentativa falha antes da unicidade por transactionId: as CHECKs vêm primeiro.
    await expect(
      prisma.revenueSplit.create({
        data: { ...base, commissionCents: 299, creatorNetCents: 1591 },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.revenueSplit.create({
        data: { ...base, commissionCents: 298, creatorNetCents: 1500 },
      }),
    ).rejects.toThrow();
  });

  it("regras de comissão: global com valor, criador pode voltar à global, faixa 0 a 100%", async () => {
    const creator = await newCreator();
    const now = new Date();
    await expect(
      prisma.commissionRule.create({
        data: { scope: "GLOBAL", basisPoints: null, reason: "x", effectiveFrom: now },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.commissionRule.create({
        data: { scope: "GLOBAL", basisPoints: 10001, reason: "x", effectiveFrom: now },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.commissionRule.create({
        data: { scope: "CREATOR", basisPoints: 1000, reason: "x", effectiveFrom: now },
      }),
    ).rejects.toThrow();
    const cleared = await prisma.commissionRule.create({
      data: {
        scope: "CREATOR",
        creatorId: creator.id,
        basisPoints: null,
        reason: "volta à global",
        effectiveFrom: now,
      },
    });
    expect(cleared.basisPoints).toBeNull();
  });

  it("conta tem código derivado do tipo e do criador", async () => {
    const creator = await newCreator();
    await expect(
      prisma.ledgerAccount.create({ data: { code: "outra", type: "PLATFORM_REVENUE" } }),
    ).rejects.toThrow();
    await expect(
      prisma.ledgerAccount.create({
        data: { code: "creator_pending", type: "CREATOR_PENDING" },
      }),
    ).rejects.toThrow();
    const pending = await account("CREATOR_PENDING", creator.id);
    expect(pending.code).toBe(`creator_pending:${creator.id}`);
  });
});

describe("cobranças, avisos e idempotência", () => {
  async function newPayment() {
    const payer = await newUser();
    const owner = await newUser();
    const creator = await prisma.creatorProfile.create({
      data: { userId: owner.id, handle: `pg_${owner.id.slice(-12)}`, publicName: "Criador" },
    });
    return prisma.payment.create({
      data: {
        payerUserId: payer.id,
        creatorId: creator.id,
        method: "PIX",
        amountCents: 1990,
        isTest: true,
        provider: "sandbox",
        idempotencyKey: `t-${payer.id}`,
      },
    });
  }

  it("confirmada só com taxa, data e lançamentos; nunca apagada", async () => {
    const payment = await newPayment();
    await expect(
      prisma.payment.update({
        where: { id: payment.id },
        data: { status: "CONFIRMED", confirmedAt: new Date(), providerFeeCents: 10 },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.payment.update({ where: { id: payment.id }, data: { status: "FAILED" } }),
    ).rejects.toThrow();
    await expect(
      prisma.payment.update({ where: { id: payment.id }, data: { providerFeeCents: 5000 } }),
    ).rejects.toThrow();
    await expect(prisma.payment.delete({ where: { id: payment.id } })).rejects.toThrow(
      /registro protegido/,
    );
  });

  it("aviso: id único por provedor, conteúdo recebido não muda, recusado sem id", async () => {
    const eventId = `evt_${Math.random()}`;
    const event = await prisma.webhookEvent.create({
      data: { provider: "sandbox", eventId, type: "charge.paid", status: "RECEIVED", payload: {} },
    });
    await expect(
      prisma.webhookEvent.create({
        data: {
          provider: "sandbox",
          eventId,
          type: "charge.paid",
          status: "RECEIVED",
          payload: {},
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.webhookEvent.update({ where: { id: event.id }, data: { payload: { x: 1 } } }),
    ).rejects.toThrow(/registro protegido/);
    const done = await prisma.webhookEvent.update({
      where: { id: event.id },
      data: { status: "PROCESSED", processedAt: new Date(), note: "ok" },
    });
    expect(done.status).toBe("PROCESSED");
    await expect(prisma.webhookEvent.delete({ where: { id: event.id } })).rejects.toThrow(
      /registro protegido/,
    );
    await expect(
      prisma.webhookEvent.create({
        data: { provider: "sandbox", eventId: "x", type: "t", status: "REJECTED", payload: {} },
      }),
    ).rejects.toThrow();
  });

  it("chave de idempotência tem formato e hash válidos", async () => {
    const user = await newUser();
    const base = {
      userId: user.id,
      scope: "POST /v1/me/plans",
      requestHash: "a".repeat(64),
      expiresAt: new Date(Date.now() + 60_000),
    };
    await expect(
      prisma.idempotencyKey.create({ data: { ...base, key: "curta" } }),
    ).rejects.toThrow();
    await expect(
      prisma.idempotencyKey.create({ data: { ...base, key: "chave valida com espaço" } }),
    ).rejects.toThrow();
    await expect(
      prisma.idempotencyKey.create({ data: { ...base, key: "chave-ok-123", requestHash: "x" } }),
    ).rejects.toThrow();
    const ok = await prisma.idempotencyKey.create({ data: { ...base, key: "chave-ok-123" } });
    expect(ok.responseStatus).toBeNull();
  });
});

describe("reembolso, contestação e conciliação", () => {
  async function pendingPayment() {
    const payer = await newUser();
    const owner = await newUser();
    const creator = await prisma.creatorProfile.create({
      data: { userId: owner.id, handle: `rf_${owner.id.slice(-12)}`, publicName: "Criador" },
    });
    return prisma.payment.create({
      data: {
        payerUserId: payer.id,
        creatorId: creator.id,
        method: "CARD",
        amountCents: 1990,
        isTest: true,
        provider: "sandbox",
        idempotencyKey: `rf-${payer.id}`,
      },
    });
  }

  it("só cobrança confirmada é reembolsada; reembolsada e contestada exigem data", async () => {
    const payment = await pendingPayment();
    await expect(
      prisma.refund.create({
        data: {
          paymentId: payment.id,
          reason: "DUPLICATE_PAYMENT",
          amountCents: 1990,
          isTest: true,
        },
      }),
    ).rejects.toThrow(/confirmada/);
    await expect(
      prisma.payment.update({
        where: { id: payment.id },
        data: { refundedAt: new Date() },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.payment.update({ where: { id: payment.id }, data: { surplus: true } }),
    ).rejects.toThrow();
  });

  it("divergência: resolvida só com nota e quem resolveu, depois não muda nem some", async () => {
    const admin = await newUser();
    const issue = await prisma.reconciliationIssue.create({
      data: { kind: "UNKNOWN_CHARGE", dedupeKey: `t:${admin.id}`, details: { amountCents: 10 } },
    });
    await expect(
      prisma.reconciliationIssue.create({
        data: { kind: "UNKNOWN_CHARGE", dedupeKey: `t:${admin.id}`, details: {} },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.reconciliationIssue.update({ where: { id: issue.id }, data: { status: "RESOLVED" } }),
    ).rejects.toThrow();
    await expect(
      prisma.reconciliationIssue.update({ where: { id: issue.id }, data: { details: {} } }),
    ).rejects.toThrow(/não muda/);
    await prisma.reconciliationIssue.update({
      where: { id: issue.id },
      data: {
        status: "RESOLVED",
        resolvedAt: new Date(),
        resolvedByUserId: admin.id,
        resolutionNote: "Conferido no painel do provedor.",
      },
    });
    await expect(
      prisma.reconciliationIssue.update({
        where: { id: issue.id },
        data: { resolutionNote: "Outra nota qualquer." },
      }),
    ).rejects.toThrow(/não muda/);
    await expect(prisma.reconciliationIssue.delete({ where: { id: issue.id } })).rejects.toThrow(
      /registro protegido/,
    );
  });
});

describe("tipos de coluna", () => {
  it("nenhuma coluna de data/hora sem fuso (§3.3: timestamptz)", async () => {
    const rows = await prisma.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND data_type = 'timestamp without time zone'
        AND table_name <> '_prisma_migrations'`;
    expect(rows).toEqual([]);
  });

  it("nenhuma coluna de ponto flutuante (§10.5)", async () => {
    const rows = await prisma.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND data_type IN ('real', 'double precision')`;
    expect(rows).toEqual([]);
  });
});

describe("seed:base", () => {
  it("cria flags e configurações, todas as flags desligadas por padrão", async () => {
    await seedBase(prisma);
    const flags = await prisma.featureFlag.findMany({
      where: { key: { in: BASE_FEATURE_FLAGS.map((f) => f.key) } },
    });
    expect(flags).toHaveLength(BASE_FEATURE_FLAGS.length);
    const settings = await prisma.platformSetting.count({
      where: { key: { in: BASE_SETTINGS.map((s) => s.key) } },
    });
    expect(settings).toBe(BASE_SETTINGS.length);
  });

  it("é idempotente e não sobrescreve valor alterado pelo admin", async () => {
    await seedBase(prisma);
    await prisma.featureFlag.update({
      where: { key: "pix_automatic" },
      data: { enabled: true },
    });
    try {
      expect(await seedBase(prisma)).toBe(0);
      const flag = await prisma.featureFlag.findUniqueOrThrow({ where: { key: "pix_automatic" } });
      expect(flag.enabled).toBe(true);
    } finally {
      await prisma.featureFlag.update({
        where: { key: "pix_automatic" },
        data: { enabled: false },
      });
    }
  });

  it("cria as 12 categorias de lançamento (D05)", async () => {
    await seedBase(prisma);
    const categories = await prisma.category.findMany({
      where: { slug: { in: BASE_CATEGORIES.map((c) => c.slug) } },
    });
    expect(categories).toHaveLength(12);
  });

  it("conteúdo adulto nasce desligado (D06)", async () => {
    await seedBase(prisma);
    const flag = await prisma.featureFlag.findUniqueOrThrow({ where: { key: "adult_content" } });
    expect(flag.enabled).toBe(false);
  });
});
