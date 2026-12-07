import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { Prisma } from "@pc/db";
import {
  adminSession,
  authDeps,
  authed,
  config,
  creatorSession,
  emailsTo,
  PASSWORD,
  prisma,
  send,
  setupAuthHarness,
  verifiedSession,
} from "../../test/auth-harness.js";
import { ProviderRequestError } from "../../providers/payments/index.js";
import {
  SANDBOX_CARD_TOKENS,
  SandboxPaymentProvider,
} from "../../providers/payments/sandbox-payment-provider.js";
import { totpAt } from "../auth/two-factor/totp.js";
import { checkLedgerInvariant, creatorLedgerBalances } from "../ledger/ledger.service.js";
import { processPayout, releaseDueBalances } from "./payouts.service.js";

setupAuthHarness();

type Session = { token: string; csrf: string };

const DAY = 86_400_000;
const CPF = "529.982.247-25";
const provider = () =>
  new SandboxPaymentProvider(prisma, config.PAYMENTS_SANDBOX_WEBHOOK_SECRET, null);
const deps = () => ({ ...authDeps(), provider: provider() });

class RefusingPayouts extends SandboxPaymentProvider {
  override createPayout(): Promise<never> {
    return Promise.reject(new ProviderRequestError("Chave Pix não encontrada (simulação)."));
  }
}

// Mínimo de repasse baixo para os testes; a configuração volta ao original depois.
let savedFinance: Prisma.InputJsonValue | null = null;
async function setFinance(values: Record<string, Prisma.InputJsonValue>) {
  const row = await prisma.platformSetting.findUniqueOrThrow({
    where: { key: "finance.parameters" },
  });
  savedFinance ??= row.value as Prisma.InputJsonValue;
  await prisma.platformSetting.update({
    where: { key: "finance.parameters" },
    data: { value: { ...(row.value as Prisma.InputJsonObject), ...values } },
  });
}
afterEach(async () => {
  if (savedFinance !== null) {
    await prisma.platformSetting.update({
      where: { key: "finance.parameters" },
      data: { value: savedFinance },
    });
    savedFinance = null;
  }
});

function api(session: Session, method: "GET" | "POST" | "PUT", url: string, payload?: object) {
  const write = method !== "GET";
  return send({
    method,
    url: `/v1${url}`,
    headers: {
      ...authed(session.token, write ? session.csrf : undefined),
      ...(url === "/checkout" || url === "/me/creator/payouts"
        ? { "idempotency-key": randomUUID() }
        : {}),
    },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

/** Ativa o 2FA e devolve os códigos de recuperação (cada um vale uma vez). */
async function enableTwoFactor(session: Session): Promise<string[]> {
  const setup = await api(session, "POST", "/auth/two-factor/setup", {
    currentPassword: PASSWORD,
  });
  const confirm = await api(session, "POST", "/auth/two-factor/confirm", {
    code: totpAt(setup.json().secret, new Date()),
  });
  expect(confirm.statusCode).toBe(200);
  return confirm.json().recoveryCodes as string[];
}

/** Criador verificado, com 2FA, vendendo um plano de R$ 20,00 e `count` assinantes no cartão. */
async function earningCreator(count = 1) {
  const creator = await creatorSession();
  await prisma.creatorProfile.update({
    where: { id: creator.creatorId },
    data: { status: "ACTIVE", kycApprovedAt: new Date() },
  });
  const plan = await prisma.plan.create({
    data: {
      creatorId: creator.creatorId,
      name: "Apoio",
      benefits: ["Posts exclusivos"],
      position: 0,
      prices: { create: { amountCents: 2000 } },
    },
  });
  const paymentIds: string[] = [];
  const fans: Session[] = [];
  for (let i = 0; i < count; i += 1) {
    const fan = await verifiedSession();
    const res = await api(fan, "POST", "/checkout", {
      planId: plan.id,
      method: "CARD",
      cardToken: SANDBOX_CARD_TOKENS.approve,
    });
    expect(res.statusCode).toBe(201);
    paymentIds.push(res.json().payment.id as string);
    fans.push(fan);
  }
  const codes = await enableTwoFactor(creator);
  return { creator, codes, paymentIds, fans, plan };
}

const accountBody = (code: string, overrides: Record<string, unknown> = {}) => ({
  personType: "INDIVIDUAL",
  holderName: "Criadora Teste",
  document: CPF,
  pixKeyType: "CPF",
  pixKey: CPF,
  code,
  ...overrides,
});

async function finance(session: Session) {
  const res = await api(session, "GET", "/me/creator/finance");
  expect(res.statusCode).toBe(200);
  return res.json();
}

async function userIdOf(email: string) {
  return (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
}

const releaseAll = () => releaseDueBalances(authDeps(), new Date(Date.now() + 15 * DAY));

describe("liberação do saldo (D33)", () => {
  it("passa o líquido de pendente para disponível depois do prazo, uma vez só, e avisa", async () => {
    const { creator, paymentIds } = await earningCreator(2);
    const before = await creatorLedgerBalances(prisma, creator.creatorId);
    expect(before.pendingCents).toBeGreaterThan(0);
    expect(before.availableCents).toBe(0);

    // Ainda dentro do prazo: nada muda.
    await releaseDueBalances(authDeps(), new Date(Date.now() + DAY));
    expect(await creatorLedgerBalances(prisma, creator.creatorId)).toEqual(before);

    expect(await releaseAll()).toBeGreaterThanOrEqual(2);
    const after = await creatorLedgerBalances(prisma, creator.creatorId);
    expect(after).toEqual({
      pendingCents: 0,
      availableCents: before.pendingCents,
      inPayoutCents: 0,
    });
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentIds[0] ?? "" } });
    expect(payment.balanceReleasedAt).not.toBeNull();

    // Repetir não libera de novo.
    await releaseAll();
    expect(await creatorLedgerBalances(prisma, creator.creatorId)).toEqual(after);
    const notes = await prisma.notification.findMany({
      where: { userId: creator.userId, type: "CREATOR_BALANCE_RELEASED" },
    });
    expect(notes).toHaveLength(1);
    expect(
      (await emailsTo(creator.email)).some((m) => m.subject.startsWith("Saldo liberado")),
    ).toBe(true);
    expect((await checkLedgerInvariant(prisma)).unbalancedTransactions).toBe(0);
  });

  it("reembolso depois da liberação sai do disponível (pode ficar negativo, D38)", async () => {
    const { creator, fans, paymentIds } = await earningCreator(1);
    await releaseAll();
    const released = await creatorLedgerBalances(prisma, creator.creatorId);
    const fan = fans[0];
    if (!fan) throw new Error("sem assinante");
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentIds[0] ?? "" } });
    const res = await api(fan, "POST", `/me/subscriptions/${payment.subscriptionId}/refund`);
    expect(res.statusCode).toBe(200);
    const after = await creatorLedgerBalances(prisma, creator.creatorId);
    expect(after.pendingCents).toBe(0);
    expect(after.availableCents).toBe(0);
    expect(released.availableCents).toBeGreaterThan(0);
  });
});

describe("dados de recebimento (D35)", () => {
  it("exige 2FA e código válido; chave CPF precisa ser o documento do titular", async () => {
    const creator = await creatorSession();
    const noTwoFactor = await api(
      creator,
      "PUT",
      "/me/creator/payout-account",
      accountBody("123456"),
    );
    expect(noTwoFactor.statusCode).toBe(409);

    const codes = await enableTwoFactor(creator);
    const wrongCode = await api(
      creator,
      "PUT",
      "/me/creator/payout-account",
      accountBody("000000"),
    );
    expect(wrongCode.statusCode).toBe(400);

    const otherCpf = await api(
      creator,
      "PUT",
      "/me/creator/payout-account",
      accountBody(codes[0] ?? "", { pixKey: "111.444.777-35" }),
    );
    expect(otherCpf.statusCode).toBe(400);

    const ok = await api(creator, "PUT", "/me/creator/payout-account", accountBody(codes[0] ?? ""));
    expect(ok.statusCode).toBe(200);
    const body = ok.json();
    expect(body.account).toMatchObject({
      holderName: "Criadora Teste",
      documentMasked: "***.982.247-**",
      pixKeyType: "CPF",
      simulatedCheck: true,
    });
    // Nada do documento inteiro sai na resposta nem fica em texto no banco.
    expect(JSON.stringify(body)).not.toContain("52998224725");
    const row = await prisma.payoutAccount.findFirstOrThrow({
      where: { creatorId: creator.creatorId },
    });
    expect(row.documentEncrypted).not.toContain("52998224725");
    expect(row.pixKeyEncrypted).not.toContain("52998224725");
    // O primeiro cadastro não bloqueia.
    expect(body.accountLockedUntil).toBeNull();
    // O código de recuperação não vale duas vezes.
    const reused = await api(
      creator,
      "PUT",
      "/me/creator/payout-account",
      accountBody(codes[0] ?? ""),
    );
    expect(reused.statusCode).toBe(400);
  });

  it("trocar a chave bloqueia repasses pelo prazo configurado, avisa e audita", async () => {
    const creator = await creatorSession();
    const codes = await enableTwoFactor(creator);
    await api(creator, "PUT", "/me/creator/payout-account", accountBody(codes[0] ?? ""));
    const changed = await api(
      creator,
      "PUT",
      "/me/creator/payout-account",
      accountBody(codes[1] ?? "", { pixKeyType: "EMAIL", pixKey: "Recebe@Exemplo.test" }),
    );
    expect(changed.statusCode).toBe(200);
    const body = changed.json();
    expect(body.account.pixKeyMasked).toBe("r***@exemplo.test");
    expect(body.blockers).toContain("ACCOUNT_LOCKED");
    const locked = new Date(body.accountLockedUntil).getTime() - Date.now();
    expect(locked).toBeGreaterThan(47 * 3_600_000);

    const accounts = await prisma.payoutAccount.findMany({
      where: { creatorId: creator.creatorId },
    });
    expect(accounts.filter((a) => a.replacedAt === null)).toHaveLength(1);
    const mails = await emailsTo(creator.email);
    expect(mails.some((m) => m.subject.startsWith("Dados de recebimento alterados"))).toBe(true);
    const audit = await prisma.auditLog.findMany({
      where: { action: "payout_account.changed", actorUserId: creator.userId },
    });
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit[0])).not.toContain("52998224725");

    // O banco não deixa editar dados antigos.
    await expect(
      prisma.payoutAccount.update({
        where: { id: accounts[0]?.id ?? "" },
        data: { holderName: "Outra Pessoa" },
      }),
    ).rejects.toThrow();
  });
});

describe("repasse simulado (§10.7)", () => {
  async function readyToWithdraw() {
    await setFinance({ payoutMinCents: 1000 });
    const setup = await earningCreator(2);
    await releaseAll();
    const saved = await api(
      setup.creator,
      "PUT",
      "/me/creator/payout-account",
      accountBody(setup.codes[0] ?? ""),
    );
    expect(saved.statusCode).toBe(200);
    return { ...setup, available: saved.json().availableCents as number };
  }

  it("pede, reserva o valor, um aberto por vez; super administrador aprova e paga", async () => {
    const { creator, codes, available } = await readyToWithdraw();
    expect(available).toBeGreaterThan(1000);

    const belowMin = await api(creator, "POST", "/me/creator/payouts", {
      amountCents: 999,
      code: codes[1],
    });
    expect(belowMin.statusCode).toBe(409);
    const tooMuch = await api(creator, "POST", "/me/creator/payouts", {
      amountCents: available + 1,
      code: codes[1],
    });
    expect(tooMuch.statusCode).toBe(409);

    const ok = await api(creator, "POST", "/me/creator/payouts", {
      amountCents: 1500,
      code: codes[1],
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({
      availableCents: available - 1500,
      inPayoutCents: 1500,
      blockers: expect.arrayContaining(["OPEN_PAYOUT"]),
    });
    const again = await api(creator, "POST", "/me/creator/payouts", {
      amountCents: 1000,
      code: codes[2],
    });
    expect(again.statusCode).toBe(409);

    const payout = await prisma.payout.findFirstOrThrow({
      where: { creatorId: creator.creatorId },
    });
    expect(payout).toMatchObject({ status: "REQUESTED", isTest: true, amountCents: 1500 });

    const admin = await adminSession("ADMIN");
    expect((await api(admin, "GET", "/admin/payouts?status=REQUESTED")).statusCode).toBe(200);
    expect((await api(admin, "POST", `/admin/payouts/${payout.id}/approve`)).statusCode).toBe(403);

    const superAdmin = await adminSession("SUPER_ADMIN");
    const approved = await api(superAdmin, "POST", `/admin/payouts/${payout.id}/approve`);
    expect(approved.statusCode).toBe(200);
    expect(approved.json()).toMatchObject({ status: "PAID", pixKeyType: "CPF" });
    expect(
      await prisma.auditLog.count({ where: { action: "payout.approved", resourceId: payout.id } }),
    ).toBe(1);

    const after = await finance(creator);
    expect(after).toMatchObject({
      availableCents: available - 1500,
      inPayoutCents: 0,
      paidOutCents: 1500,
    });
    expect(after.payouts[0]).toMatchObject({ status: "PAID", isTest: true });
    expect((await api(superAdmin, "POST", `/admin/payouts/${payout.id}/approve`)).statusCode).toBe(
      409,
    );
    const types = (
      await prisma.notification.findMany({
        where: { userId: creator.userId },
        select: { type: true },
      })
    ).map((n) => n.type);
    expect(types).toContain("PAYOUT_PAID");
    expect((await checkLedgerInvariant(prisma)).unbalancedTransactions).toBe(0);
  });

  it("recusa com motivo devolve o valor ao disponível; ninguém decide o próprio repasse", async () => {
    const { creator, codes, available } = await readyToWithdraw();
    const ok = await api(creator, "POST", "/me/creator/payouts", {
      amountCents: 1200,
      code: codes[1],
    });
    expect(ok.statusCode).toBe(201);
    const payout = await prisma.payout.findFirstOrThrow({
      where: { creatorId: creator.creatorId },
    });

    // Um super administrador que também é o criador não aprova o próprio repasse.
    await prisma.user.update({ where: { id: creator.userId }, data: { role: "SUPER_ADMIN" } });
    expect((await api(creator, "POST", `/admin/payouts/${payout.id}/approve`)).statusCode).toBe(
      409,
    );
    await prisma.user.update({ where: { id: creator.userId }, data: { role: "CREATOR" } });

    const superAdmin = await adminSession("SUPER_ADMIN");
    const short = await api(superAdmin, "POST", `/admin/payouts/${payout.id}/reject`, {
      reason: "curto",
    });
    expect(short.statusCode).toBe(400);
    const rejected = await api(superAdmin, "POST", `/admin/payouts/${payout.id}/reject`, {
      reason: "Chave Pix em nome de outra pessoa.",
    });
    expect(rejected.statusCode).toBe(200);
    expect(rejected.json().status).toBe("REJECTED");
    expect(await finance(creator)).toMatchObject({ availableCents: available, inPayoutCents: 0 });
    expect(
      await prisma.auditLog.count({ where: { action: "payout.rejected", resourceId: payout.id } }),
    ).toBe(1);
  });

  it("recusa do provedor encerra com falha e devolve o valor; terminado não muda no banco", async () => {
    const { creator, codes, available } = await readyToWithdraw();
    await api(creator, "POST", "/me/creator/payouts", { amountCents: 1100, code: codes[1] });
    const payout = await prisma.payout.findFirstOrThrow({
      where: { creatorId: creator.creatorId },
    });
    const superAdmin = await adminSession("SUPER_ADMIN");
    const superId = await userIdOf(superAdmin.email);
    await prisma.payout.update({
      where: { id: payout.id },
      data: { status: "APPROVED", decidedByUserId: superId, decidedAt: new Date() },
    });
    const refusing = new RefusingPayouts(prisma, config.PAYMENTS_SANDBOX_WEBHOOK_SECRET, null);
    expect(await processPayout({ ...authDeps(), provider: refusing }, payout.id)).toBe("FAILED");
    const failed = await prisma.payout.findUniqueOrThrow({ where: { id: payout.id } });
    expect(failed).toMatchObject({
      status: "FAILED",
      failureReason: expect.stringContaining("Chave"),
    });
    expect(await finance(creator)).toMatchObject({ availableCents: available, inPayoutCents: 0 });
    // Repetir não faz nada; o banco não volta um repasse terminado.
    expect(await processPayout(deps(), payout.id)).toBe("SKIPPED");
    await expect(
      prisma.payout.update({ where: { id: payout.id }, data: { status: "APPROVED" } }),
    ).rejects.toThrow();
  });

  it("sem verificação de identidade ou com chave recém-trocada não pede repasse", async () => {
    const { creator, codes } = await readyToWithdraw();
    await prisma.creatorProfile.update({
      where: { id: creator.creatorId },
      data: { kycApprovedAt: null },
    });
    const noKyc = await api(creator, "POST", "/me/creator/payouts", {
      amountCents: 1000,
      code: codes[1],
    });
    expect(noKyc.statusCode).toBe(409);
    await prisma.creatorProfile.update({
      where: { id: creator.creatorId },
      data: { kycApprovedAt: new Date() },
    });
    await api(
      creator,
      "PUT",
      "/me/creator/payout-account",
      accountBody(codes[2] ?? "", { pixKeyType: "EVP", pixKey: randomUUID() }),
    );
    const locked = await api(creator, "POST", "/me/creator/payouts", {
      amountCents: 1000,
      code: codes[3],
    });
    expect(locked.statusCode).toBe(409);
    expect(await prisma.payout.count({ where: { creatorId: creator.creatorId } })).toBe(0);
  });

  it("quem não é criador não vê financeiro; sem sessão, 401", async () => {
    const user = await verifiedSession();
    expect((await api(user, "GET", "/me/creator/finance")).statusCode).toBe(403);
    const anon = await send({ method: "GET", url: "/v1/me/creator/finance" });
    expect(anon.statusCode).toBe(401);
  });
});

describe("métricas e extrato do criador (§4.2)", () => {
  it("mostra só os números do próprio criador, com a divisão de cada pagamento", async () => {
    const { creator } = await earningCreator(2);
    await earningCreator(1); // outro criador: não entra
    const metrics = await api(creator, "GET", "/me/creator/metrics?days=30");
    expect(metrics.statusCode).toBe(200);
    const m = metrics.json();
    expect(m).toMatchObject({
      days: 30,
      activeSubscribers: 2,
      newSubscribers: 2,
      canceledSubscribers: 0,
      grossCents: 4000,
      includesTest: true,
    });
    expect(m.feesCents + m.commissionCents + m.netCents).toBe(4000);
    expect(m.growth).toHaveLength(6);
    expect(m.growth.at(-1).subscribers).toBe(2);

    const statement = await api(creator, "GET", "/me/creator/statement");
    expect(statement.statusCode).toBe(200);
    const entries = statement.json().entries;
    expect(entries).toHaveLength(2);
    for (const entry of entries) {
      expect(entry.feeCents + entry.commissionCents + entry.netCents).toBe(entry.grossCents);
      expect(entry).toMatchObject({ planName: "Apoio", method: "CARD", released: false });
    }
    // Nada de dados do assinante no extrato.
    expect(JSON.stringify(statement.json())).not.toMatch(/@|payer/);

    const user = await verifiedSession();
    expect((await api(user, "GET", "/me/creator/metrics")).statusCode).toBe(403);
    expect((await api(user, "GET", "/me/creator/statement")).statusCode).toBe(403);
  });
});

describe("exclusão da conta com dinheiro a receber", () => {
  it("criador com saldo pendente não exclui a conta", async () => {
    const { creator, codes } = await earningCreator();
    expect((await creatorLedgerBalances(prisma, creator.creatorId)).pendingCents).toBeGreaterThan(
      0,
    );
    const res = await api(creator, "POST", "/me/account/delete", {
      currentPassword: PASSWORD,
      confirmation: "EXCLUIR",
      code: codes[0],
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().detail).toContain("dinheiro a receber");
    const profile = await prisma.creatorProfile.findUniqueOrThrow({
      where: { id: creator.creatorId },
    });
    expect(profile.status).toBe("ACTIVE");
  });
});
