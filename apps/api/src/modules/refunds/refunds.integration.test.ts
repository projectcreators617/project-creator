import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { Prisma } from "@pc/db";
import {
  adminSession,
  authed,
  config,
  creatorSession,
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
import { checkLedgerInvariant, creatorLedgerBalances } from "../ledger/ledger.service.js";
import { createCharge } from "../payments/payments.service.js";
import { processWebhookEvent } from "../payments/webhooks.service.js";
import { runReconciliation } from "../reconciliation/reconciliation.service.js";
import { runSubscriptionBilling } from "../subscriptions/subscription-billing.js";
import { processPendingRefunds, requestFirstChargeRefund } from "./refunds.service.js";

setupAuthHarness();

type Session = { token: string; csrf: string };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const provider = () =>
  new SandboxPaymentProvider(prisma, config.PAYMENTS_SANDBOX_WEBHOOK_SECRET, null);

/** Provedor que recusa todo reembolso (como um provedor fora do ar ou com saldo bloqueado). */
class RefusingProvider extends SandboxPaymentProvider {
  override async refundCharge(): Promise<never> {
    throw new ProviderRequestError("Reembolso recusado pelo provedor (simulação).");
  }
}

// Alguns testes mudam a configuração financeira: ela volta ao valor original depois.
let savedFinance: Prisma.InputJsonValue | null = null;
async function setDuplicateAction(action: "ALERT" | "REFUND") {
  const row = await prisma.platformSetting.findUniqueOrThrow({
    where: { key: "finance.parameters" },
  });
  savedFinance ??= row.value as Prisma.InputJsonValue;
  await prisma.platformSetting.update({
    where: { key: "finance.parameters" },
    data: { value: { ...(row.value as Record<string, unknown>), duplicatePaymentAction: action } },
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

function api(session: Session, method: "GET" | "POST", url: string, payload?: object) {
  return send({
    method,
    url: `/v1${url}`,
    headers: {
      ...authed(session.token, method === "POST" ? session.csrf : undefined),
      ...(url === "/checkout" ? { "idempotency-key": randomUUID() } : {}),
    },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

/** Processa os avisos gerados pelo simulador para esta cobrança (o worker não roda aqui). */
async function processEventsFor(paymentId: string) {
  const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  const events = await prisma.webhookEvent.findMany({
    where: { provider: "sandbox", status: "RECEIVED" },
    orderBy: { receivedAt: "asc" },
  });
  for (const event of events) {
    if (JSON.stringify(event.payload).includes(payment.providerChargeId ?? "-")) {
      await processWebhookEvent({ prisma, provider: provider() }, { webhookEventId: event.id });
    }
  }
}

async function simulate(session: Session, paymentId: string, scenario: string) {
  const res = await api(session, "POST", `/sandbox/payments/${paymentId}/simulate`, { scenario });
  if (res.statusCode === 202) await processEventsFor(paymentId);
  return res;
}

async function sellingPlan() {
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
  const post = await prisma.post.create({
    data: {
      creatorId: creator.creatorId,
      status: "PUBLISHED",
      publishedAt: new Date(Date.now() - 60_000),
      visibility: "ALL_SUBSCRIBERS",
      title: "Exclusivo",
      bodySource: "Conteúdo",
      bodyHtml: "<p>Conteúdo</p>",
    },
  });
  return { creator, plan, post };
}

async function subscribe(fan: Session, planId: string, method: "PIX" | "CARD") {
  const res = await api(fan, "POST", "/checkout", {
    planId,
    method,
    ...(method === "CARD" ? { cardToken: SANDBOX_CARD_TOKENS.approve } : {}),
  });
  expect(res.statusCode).toBe(201);
  const started = res.json();
  if (method === "PIX")
    expect((await simulate(fan, started.payment.id, "pay")).statusCode).toBe(202);
  const row = await prisma.subscription.findUniqueOrThrow({ where: { id: started.id } });
  expect(row.status).toBe("ACTIVE");
  return {
    id: row.id,
    paymentId: started.payment.id as string,
    end: row.currentPeriodEnd ?? new Date(),
  };
}

async function activeCard() {
  const setup = await sellingPlan();
  const fan = await verifiedSession();
  return { ...setup, fan, ...(await subscribe(fan, setup.plan.id, "CARD")) };
}

const readPost = (session: Session, id: string) =>
  send({ method: "GET", url: `/v1/posts/${id}`, headers: authed(session.token) });

async function notificationTypes(userId: string) {
  const rows = await prisma.notification.findMany({ where: { userId }, select: { type: true } });
  return rows.map((row) => row.type);
}

async function userId(email: string) {
  return (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
}

describe("reembolso da primeira cobrança pelo assinante (D51)", () => {
  it("dentro do prazo: devolve, estorna no ledger, encerra e revoga o acesso", async () => {
    const { creator, plan, post, fan, id, paymentId } = await activeCard();
    const before = await api(fan, "GET", `/me/subscriptions/${id}`);
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(before.json().refundableUntil).toBe(
      new Date((payment.confirmedAt?.getTime() ?? 0) + 7 * DAY).toISOString(),
    );
    expect((await readPost(fan, post.id)).json().locked).toBe(false);
    const pendingBefore = (await creatorLedgerBalances(prisma, creator.creatorId)).pendingCents;
    expect(pendingBefore).toBeGreaterThan(0);

    const res = await api(fan, "POST", `/me/subscriptions/${id}/refund`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      status: "REFUNDED",
      canCancel: false,
      refundableUntil: null,
      payment: { id: paymentId, status: "REFUNDED", refundStatus: "SUCCEEDED" },
    });
    expect((await readPost(fan, post.id)).json().locked).toBe(true);

    // Ledger: a divisão foi desfeita; o saldo pendente do criador voltou a zero.
    const refund = await prisma.refund.findUniqueOrThrow({
      where: { paymentId },
      include: { ledgerTransaction: { include: { entries: true } } },
    });
    expect(refund).toMatchObject({
      reason: "FIRST_CHARGE_WINDOW",
      status: "SUCCEEDED",
      amountCents: 2000,
      attempts: 1,
    });
    expect(refund.ledgerTransaction?.kind).toBe("REFUND");
    expect((await creatorLedgerBalances(prisma, creator.creatorId)).pendingCents).toBe(0);
    expect(await checkLedgerInvariant(prisma)).toEqual({
      totalCents: 0n,
      unbalancedTransactions: 0,
    });

    // Avisos para os dois lados; auditoria do pedido.
    expect(await notificationTypes(await userId((fan as { email: string }).email))).toContain(
      "SUBSCRIPTION_REFUNDED",
    );
    expect(await notificationTypes(creator.userId)).toContain("CREATOR_SUBSCRIPTION_REFUNDED");
    expect(
      await prisma.auditLog.count({ where: { action: "refund.requested", resourceId: refund.id } }),
    ).toBe(1);

    // Pedir de novo: conflito. Assinar o mesmo plano de novo: sem novo prazo de reembolso.
    expect((await api(fan, "POST", `/me/subscriptions/${id}/refund`)).statusCode).toBe(409);
    const again = await subscribe(fan, plan.id, "CARD");
    expect(
      (await api(fan, "GET", `/me/subscriptions/${again.id}`)).json().refundableUntil,
    ).toBeNull();
    expect((await api(fan, "POST", `/me/subscriptions/${again.id}/refund`)).statusCode).toBe(409);
  });

  it("fora do prazo, de outra pessoa ou sem sessão: recusado", async () => {
    const { fan, id, paymentId } = await activeCard();
    const stranger = await verifiedSession();
    expect((await api(stranger, "POST", `/me/subscriptions/${id}/refund`)).statusCode).toBe(404);
    expect(
      (await send({ method: "POST", url: `/v1/me/subscriptions/${id}/refund` })).statusCode,
    ).toBe(401);

    await prisma.payment.update({
      where: { id: paymentId },
      data: { confirmedAt: new Date(Date.now() - 8 * DAY) },
    });
    expect((await api(fan, "GET", `/me/subscriptions/${id}`)).json().refundableUntil).toBeNull();
    expect((await api(fan, "POST", `/me/subscriptions/${id}/refund`)).statusCode).toBe(409);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe(
      "CONFIRMED",
    );
  });

  it("provedor recusa: pedido fica recusado, vira item da conciliação, e pode ser refeito", async () => {
    const { fan, id, paymentId } = await activeCard();
    const refusing = new RefusingProvider(prisma, config.PAYMENTS_SANDBOX_WEBHOOK_SECRET, null);
    const outcome = await requestFirstChargeRefund(
      { prisma, provider: refusing },
      { userId: await userId((fan as { email: string }).email) } as Parameters<
        typeof requestFirstChargeRefund
      >[1],
      id,
      { ipAddress: null, userAgent: null, requestId: null },
    );
    expect(outcome).toBe("FAILED");
    const refund = await prisma.refund.findUniqueOrThrow({ where: { paymentId } });
    expect(refund).toMatchObject({ status: "FAILED", attempts: 1 });
    expect(refund.failureReason).toContain("recusado");
    expect(
      await prisma.reconciliationIssue.count({
        where: { kind: "REFUND_FAILED", paymentId, status: "OPEN" },
      }),
    ).toBe(1);
    // A cobrança e a assinatura não mudaram.
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe(
      "CONFIRMED",
    );
    const view = (await api(fan, "GET", `/me/subscriptions/${id}`)).json();
    expect(view).toMatchObject({ status: "ACTIVE", payment: { refundStatus: "FAILED" } });
    expect(view.refundableUntil).not.toBeNull();

    // O assinante tenta de novo (o provedor voltou): o mesmo pedido é concluído.
    const retry = await api(fan, "POST", `/me/subscriptions/${id}/refund`);
    expect(retry.json()).toMatchObject({
      status: "REFUNDED",
      payment: { refundStatus: "SUCCEEDED" },
    });
    expect((await prisma.refund.findUniqueOrThrow({ where: { paymentId } })).attempts).toBe(2);
  });
});

describe("reembolso concedido pela administração (D52)", () => {
  it("só SUPER_ADMIN reembolsa; renovação reembolsada encerra a assinatura", async () => {
    const { fan, id, end } = await activeCard();
    await runSubscriptionBilling({ prisma, provider: provider() }, new Date(end.getTime() + HOUR), {
      subscriptionIds: [id],
    });
    const renewal = await prisma.payment.findFirstOrThrow({
      where: { subscriptionId: id, periodStart: end },
    });
    expect(renewal.status).toBe("CONFIRMED");
    // Renovação não tem prazo de reembolso pelo assinante.
    expect((await api(fan, "GET", `/me/subscriptions/${id}`)).json().refundableUntil).toBeNull();

    const admin = await adminSession("ADMIN");
    const list = await api(admin, "GET", "/admin/payments?status=CONFIRMED");
    expect(list.statusCode).toBe(200);
    const row = list.json().payments.find((item: { id: string }) => item.id === renewal.id);
    expect(row).toMatchObject({ canRefund: true, isTest: true, status: "CONFIRMED" });
    const note = { note: "Assinante cobrado duas vezes por engano do banco." };
    expect(
      (await api(admin, "POST", `/admin/payments/${renewal.id}/refund`, note)).statusCode,
    ).toBe(403);

    const superAdmin = await adminSession("SUPER_ADMIN");
    const short = await api(superAdmin, "POST", `/admin/payments/${renewal.id}/refund`, {
      note: "curto",
    });
    expect(short.statusCode).toBe(400);
    const res = await api(superAdmin, "POST", `/admin/payments/${renewal.id}/refund`, note);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      status: "REFUNDED",
      canRefund: false,
      refund: { status: "SUCCEEDED", reason: "ADMIN_GRANTED", note: note.note },
    });
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id } })).status).toBe(
      "REFUNDED",
    );
    // Já reembolsado: conflito.
    expect(
      (await api(superAdmin, "POST", `/admin/payments/${renewal.id}/refund`, note)).statusCode,
    ).toBe(409);
    expect(
      await prisma.auditLog.count({
        where: {
          action: "refund.granted",
          actor: { email: superAdmin.email },
        },
      }),
    ).toBe(1);
  });
});

describe("contestação no cartão (chargeback)", () => {
  it("o aviso do provedor encerra a assinatura, revoga o acesso e retira o valor", async () => {
    const { creator, post, fan, id, paymentId } = await activeCard();
    const res = await simulate(fan, paymentId, "chargeback");
    expect(res.statusCode).toBe(202);

    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
      include: { chargeback: { include: { ledgerTransaction: true } } },
    });
    expect(payment.status).toBe("CHARGED_BACK");
    expect(payment.chargeback).toMatchObject({ amountCents: 2000, isTest: true });
    expect(payment.chargeback?.ledgerTransaction.kind).toBe("CHARGEBACK");
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id } })).status).toBe(
      "CHARGEBACK",
    );
    expect((await readPost(fan, post.id)).json().locked).toBe(true);
    expect((await creatorLedgerBalances(prisma, creator.creatorId)).pendingCents).toBe(0);
    expect(await notificationTypes(creator.userId)).toContain("CREATOR_CHARGEBACK");
    expect(await checkLedgerInvariant(prisma)).toEqual({
      totalCents: 0n,
      unbalancedTransactions: 0,
    });

    // Contestação repetida ou de cobrança não paga: recusada.
    expect((await simulate(fan, paymentId, "chargeback")).statusCode).toBe(409);
  });

  it("Pix não tem contestação no cartão", async () => {
    const { plan } = await sellingPlan();
    const fan = await verifiedSession();
    const sub = await subscribe(fan, plan.id, "PIX");
    expect((await simulate(fan, sub.paymentId, "chargeback")).statusCode).toBe(409);
  });
});

describe("pagamento em dobro para o mesmo período (§10.8)", () => {
  /** Uma segunda cobrança para o período já pago (o assinante pagou o Pix duas vezes). */
  async function payTwice() {
    const { plan } = await sellingPlan();
    const fan = await verifiedSession();
    const sub = await subscribe(fan, plan.id, "PIX");
    const row = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    const periodStart = row.currentPeriodStart ?? new Date();
    // A primeira renovação paga leva o período adiante; outra cobrança do mesmo período sobra.
    const extra = await createCharge(
      { prisma, provider: provider() },
      {
        payerUserId: row.subscriberUserId,
        creatorId: row.creatorId,
        subscriptionId: row.id,
        periodStart: new Date(periodStart.getTime() - 30 * DAY),
        expiresAt: new Date(Date.now() + DAY),
        amountCents: row.amountCents,
        method: "PIX",
        description: "Cobrança repetida (teste)",
        idempotencyKey: `test:duplicate:${randomUUID()}`,
      },
    );
    expect((await simulate(fan, extra.id, "pay")).statusCode).toBe(202);
    return { fan, sub, extraId: extra.id };
  }

  it("configuração ALERTA: fica marcado e vira item da conciliação; a assinatura não muda", async () => {
    await setDuplicateAction("ALERT");
    const { sub, extraId } = await payTwice();
    const extra = await prisma.payment.findUniqueOrThrow({ where: { id: extraId } });
    expect(extra).toMatchObject({ status: "CONFIRMED", surplus: true });
    expect(
      await prisma.reconciliationIssue.findUniqueOrThrow({
        where: { dedupeKey: `surplus:${extraId}` },
      }),
    ).toMatchObject({ kind: "DUPLICATE_PAYMENT", status: "OPEN", paymentId: extraId });
    expect(await prisma.refund.count({ where: { paymentId: extraId } })).toBe(0);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe(
      "ACTIVE",
    );
  });

  it("configuração REEMBOLSAR: o job devolve sozinho e a assinatura continua ativa", async () => {
    await setDuplicateAction("REFUND");
    const { fan, sub, extraId } = await payTwice();
    expect(await prisma.refund.findUniqueOrThrow({ where: { paymentId: extraId } })).toMatchObject({
      status: "REQUESTED",
      reason: "DUPLICATE_PAYMENT",
      requestedByUserId: null,
    });

    await processPendingRefunds({ prisma, provider: provider() });
    const extra = await prisma.payment.findUniqueOrThrow({
      where: { id: extraId },
      include: { refund: true },
    });
    expect(extra.status).toBe("REFUNDED");
    expect(extra.refund?.status).toBe("SUCCEEDED");
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id } })).status).toBe(
      "ACTIVE",
    );
    expect(await notificationTypes(await userId((fan as { email: string }).email))).toContain(
      "PAYMENT_REFUNDED",
    );
  });
});

describe("conciliação com o provedor (§10.9)", () => {
  it("corrige aviso perdido, registra divergências uma vez só, e o admin resolve com nota", async () => {
    const { plan } = await sellingPlan();
    const fan = await verifiedSession();
    // Pix pago no provedor, mas o aviso nunca chegou.
    const lost = await api(fan, "POST", "/checkout", { planId: plan.id, method: "PIX" });
    const lostPayment = await prisma.payment.findUniqueOrThrow({
      where: { id: lost.json().payment.id },
    });
    await prisma.sandboxCharge.update({
      where: { id: lostPayment.providerChargeId ?? "" },
      data: { status: "PAID" },
    });
    // Cobrança desconhecida no provedor.
    const unknownId = `sbx_ch_${randomUUID()}`;
    await prisma.sandboxCharge.create({
      data: {
        id: unknownId,
        method: "PIX",
        amountCents: 999,
        feeCents: 10,
        status: "PAID",
        externalReference: randomUUID(),
        idempotencyKey: `test:unknown:${randomUUID()}`,
      },
    });

    const report = await runReconciliation({ prisma, provider: provider() });
    expect(report.fixed).toBeGreaterThanOrEqual(1);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: lostPayment.id } })).status).toBe(
      "CONFIRMED",
    );
    expect(
      (await prisma.subscription.findUniqueOrThrow({ where: { id: lost.json().id } })).status,
    ).toBe("ACTIVE");
    const unknown = await prisma.reconciliationIssue.findUniqueOrThrow({
      where: { dedupeKey: `unknown:sandbox:${unknownId}` },
    });
    expect(unknown).toMatchObject({ kind: "UNKNOWN_CHARGE", status: "OPEN" });

    // Rodar de novo não duplica.
    await runReconciliation({ prisma, provider: provider() });
    expect(await prisma.reconciliationIssue.count({ where: { providerChargeId: unknownId } })).toBe(
      1,
    );

    // Administração: ADMIN consulta; só SUPER_ADMIN resolve, com nota.
    const admin = await adminSession("ADMIN");
    const open = await api(admin, "GET", "/admin/reconciliation");
    expect(open.statusCode).toBe(200);
    expect(open.json().issues.map((issue: { id: string }) => issue.id)).toContain(unknown.id);
    const note = { note: "Cobrança criada à mão no simulador para teste." };
    expect(
      (await api(admin, "POST", `/admin/reconciliation/${unknown.id}/resolve`, note)).statusCode,
    ).toBe(403);
    const superAdmin = await adminSession("SUPER_ADMIN");
    expect(
      (await api(superAdmin, "POST", `/admin/reconciliation/${unknown.id}/resolve`, note))
        .statusCode,
    ).toBe(204);
    expect(
      (await api(superAdmin, "POST", `/admin/reconciliation/${unknown.id}/resolve`, note))
        .statusCode,
    ).toBe(409);
    expect(
      await prisma.auditLog.count({
        where: { action: "reconciliation.resolved", resourceId: unknown.id },
      }),
    ).toBe(1);
    const resolved = (await api(admin, "GET", "/admin/reconciliation?status=RESOLVED")).json();
    expect(resolved.issues.find((issue: { id: string }) => issue.id === unknown.id)).toMatchObject({
      status: "RESOLVED",
      resolutionNote: note.note,
    });
    // Conferência sob demanda: só quem cuida do financeiro, e fica na auditoria.
    expect((await api(admin, "POST", "/admin/reconciliation/run")).statusCode).toBe(403);
    expect((await api(superAdmin, "POST", "/admin/reconciliation/run")).statusCode).toBe(200);
    expect(
      await prisma.auditLog.count({
        where: { action: "reconciliation.run.manual", actor: { email: superAdmin.email } },
      }),
    ).toBe(1);
    // O banco não deixa reabrir nem apagar.
    await expect(
      prisma.reconciliationIssue.update({ where: { id: unknown.id }, data: { status: "OPEN" } }),
    ).rejects.toThrow();
    await expect(
      prisma.reconciliationIssue.delete({ where: { id: unknown.id } }),
    ).rejects.toThrow();
  });

  it("valor divergente vira item, sem aplicar o estado", async () => {
    const { plan } = await sellingPlan();
    const fan = await verifiedSession();
    const res = await api(fan, "POST", "/checkout", { planId: plan.id, method: "PIX" });
    const payment = await prisma.payment.findUniqueOrThrow({
      where: { id: res.json().payment.id },
    });
    await prisma.sandboxCharge.update({
      where: { id: payment.providerChargeId ?? "" },
      data: { status: "PAID", amountCents: payment.amountCents + 100 },
    });
    await runReconciliation({ prisma, provider: provider() });
    expect(
      await prisma.reconciliationIssue.findUniqueOrThrow({
        where: { dedupeKey: `amount:sandbox:${payment.providerChargeId}` },
      }),
    ).toMatchObject({ kind: "AMOUNT_MISMATCH", paymentId: payment.id });
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe(
      "PENDING",
    );
  });
});
