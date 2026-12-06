import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  authed,
  boss,
  config,
  creatorSession,
  emailsTo,
  encryptor,
  prisma,
  send,
  setupAuthHarness,
  verifiedSession,
} from "../../test/auth-harness.js";
import {
  SANDBOX_CARD_TOKENS,
  SandboxPaymentProvider,
} from "../../providers/payments/sandbox-payment-provider.js";
import { processWebhookEvent } from "../payments/webhooks.service.js";
import { runSubscriptionBilling } from "./subscription-billing.js";
import { sendSubscriptionEmails } from "./subscription-notices.js";
import { addBillingMonth } from "./subscription-state.js";

setupAuthHarness();

type Session = { token: string; csrf: string };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Padrões de finance.parameters (seed base). */
const GRACE_DAYS = 3;

const provider = () =>
  new SandboxPaymentProvider(prisma, config.PAYMENTS_SANDBOX_WEBHOOK_SECRET, null);

/** O ciclo de cobrança só olha a assinatura do teste (o banco de teste é compartilhado). */
function billing(subscriptionId: string, now: Date) {
  return runSubscriptionBilling({ prisma, provider: provider() }, now, {
    subscriptionIds: [subscriptionId],
  });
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
      prices: { create: { amountCents: 1500 } },
    },
  });
  return { creator, plan };
}

function api(
  session: Session,
  method: "GET" | "POST",
  url: string,
  payload?: Record<string, unknown>,
) {
  return send({
    method,
    url: `/v1${url}`,
    headers: {
      ...authed(session.token, method === "POST" ? session.csrf : undefined),
      ...(url === "/checkout" ? { "idempotency-key": randomUUID() } : {}),
    },
    ...(payload === undefined ? {} : { payload }),
  });
}

/** Pede ao simulador e processa os avisos gerados (o worker não roda nos testes). */
async function simulate(session: Session, paymentId: string, scenario: string) {
  const res = await api(session, "POST", `/sandbox/payments/${paymentId}/simulate`, { scenario });
  expect(res.statusCode).toBe(202);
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

/** Assinatura ativa: Pix pago pelo simulador, ou cartão aprovado na hora. */
async function activeSubscription(method: "PIX" | "CARD") {
  const { creator, plan } = await sellingPlan();
  const fan = await verifiedSession();
  const res = await api(fan, "POST", "/checkout", {
    planId: plan.id,
    method,
    ...(method === "CARD" ? { cardToken: SANDBOX_CARD_TOKENS.approve } : {}),
  });
  expect(res.statusCode).toBe(201);
  const started = res.json();
  if (method === "PIX") await simulate(fan, started.payment.id, "pay");
  const row = await prisma.subscription.findUniqueOrThrow({ where: { id: started.id } });
  expect(row.status).toBe("ACTIVE");
  return { creator, plan, fan, id: row.id, end: row.currentPeriodEnd ?? new Date() };
}

const detail = async (fan: Session, id: string) =>
  (await api(fan, "GET", `/me/subscriptions/${id}`)).json();

const noticeKinds = async (subscriptionId: string) =>
  (
    await prisma.subscriptionNotice.findMany({
      where: { subscriptionId },
      orderBy: { createdAt: "asc" },
    })
  ).map((notice) => notice.kind);

describe("renovação com Pix", () => {
  it("cobrança sai antes do vencimento, uma só vez, e o pagamento renova o período", async () => {
    const { fan, id, end } = await activeSubscription("PIX");

    // Antes da antecedência configurada, nada.
    await billing(id, new Date(end.getTime() - 4 * DAY));
    expect(await prisma.payment.count({ where: { subscriptionId: id } })).toBe(1);

    const first = await billing(id, new Date(end.getTime() - 2 * DAY));
    expect(first.renewalCharges).toBe(1);
    // Rodar de novo (ou dois workers) não gera outra cobrança nem outro aviso.
    await billing(id, new Date(end.getTime() - DAY));
    const renewals = await prisma.payment.findMany({
      where: { subscriptionId: id, periodStart: end },
    });
    expect(renewals).toHaveLength(1);
    expect(renewals[0]).toMatchObject({ status: "PENDING", method: "PIX", amountCents: 1500 });
    // Vale até o fim da carência.
    expect(renewals[0]?.expiresAt?.getTime()).toBe(end.getTime() + GRACE_DAYS * DAY);
    expect(await noticeKinds(id)).toEqual(["ACTIVATED", "RENEWAL_CHARGE_CREATED"]);

    const view = await detail(fan, id);
    expect(view).toMatchObject({
      status: "ACTIVE",
      canCancel: true,
      payment: { status: "PENDING", method: "PIX" },
    });

    await simulate(fan, renewals[0]?.id ?? "", "pay");
    const row = await prisma.subscription.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("ACTIVE");
    expect(row.currentPeriodStart?.toISOString()).toBe(end.toISOString());
    expect(row.currentPeriodEnd?.toISOString()).toBe(addBillingMonth(end).toISOString());
    const history = await prisma.subscriptionEvent.findMany({
      where: { subscriptionId: id },
      orderBy: { createdAt: "asc" },
    });
    expect(history.at(-1)).toMatchObject({ fromStatus: "ACTIVE", toStatus: "ACTIVE" });
  });

  it("sem pagamento: atrasada no vencimento, encerrada no fim da carência", async () => {
    const { fan, creator, id, end } = await activeSubscription("PIX");
    await billing(id, new Date(end.getTime() - 2 * DAY));

    const late = await billing(id, new Date(end.getTime() + HOUR));
    expect(late.pastDue).toBe(1);
    const view = await detail(fan, id);
    expect(view).toMatchObject({ status: "PAST_DUE", canCancel: false, canReactivate: false });
    expect(view.graceEndsAt).toBe(new Date(end.getTime() + GRACE_DAYS * DAY).toISOString());
    // A cobrança da renovação continua valendo: nenhuma nova durante a carência.
    await billing(id, new Date(end.getTime() + DAY));
    expect(await prisma.payment.count({ where: { subscriptionId: id, periodStart: end } })).toBe(1);

    const ended = await billing(id, new Date(end.getTime() + GRACE_DAYS * DAY + HOUR));
    expect(ended.graceEnded).toBe(1);
    const row = await prisma.subscription.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("EXPIRED");
    // O Pix pendente foi cancelado no provedor antes de encerrar.
    const pix = await prisma.payment.findFirstOrThrow({
      where: { subscriptionId: id, periodStart: end },
    });
    expect(pix.status).toBe("CANCELED");
    expect(await noticeKinds(id)).toEqual([
      "ACTIVATED",
      "RENEWAL_CHARGE_CREATED",
      "PAST_DUE",
      "EXPIRED",
    ]);

    // Encerrada: rodar de novo não muda nada.
    const again = await billing(id, new Date(end.getTime() + 10 * DAY));
    expect(again).toEqual({ periodEnded: 0, renewalCharges: 0, pastDue: 0, graceEnded: 0 });

    // Avisos no app: assinante e criador.
    const fanUser = await prisma.user.findUniqueOrThrow({
      where: { email: (fan as { email: string }).email },
    });
    const fanTypes = (
      await prisma.notification.findMany({ where: { userId: fanUser.id }, select: { type: true } })
    ).map((item) => item.type);
    expect(fanTypes).toEqual(
      expect.arrayContaining([
        "SUBSCRIPTION_ACTIVATED",
        "SUBSCRIPTION_RENEWAL_CHARGE",
        "SUBSCRIPTION_PAST_DUE",
        "SUBSCRIPTION_EXPIRED",
      ]),
    );
    const creatorTypes = (
      await prisma.notification.findMany({
        where: { userId: creator.userId },
        select: { type: true },
      })
    ).map((item) => item.type);
    expect(creatorTypes).toEqual(
      expect.arrayContaining(["CREATOR_NEW_SUBSCRIBER", "CREATOR_SUBSCRIPTION_ENDED"]),
    );
  });

  it("paga durante a carência: volta a ficar ativa com o período seguinte", async () => {
    const { fan, id, end } = await activeSubscription("PIX");
    await billing(id, new Date(end.getTime() - 2 * DAY));
    await billing(id, new Date(end.getTime() + HOUR));
    const pix = await prisma.payment.findFirstOrThrow({
      where: { subscriptionId: id, periodStart: end },
    });

    await simulate(fan, pix.id, "pay");
    const row = await prisma.subscription.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("ACTIVE");
    expect(row.currentPeriodEnd?.toISOString()).toBe(addBillingMonth(end).toISOString());
  });

  it("Pix da renovação expirado durante a carência: gera outro", async () => {
    const { fan, id, end } = await activeSubscription("PIX");
    await billing(id, new Date(end.getTime() - 2 * DAY));
    await billing(id, new Date(end.getTime() + HOUR));
    const first = await prisma.payment.findFirstOrThrow({
      where: { subscriptionId: id, periodStart: end },
    });
    await simulate(fan, first.id, "expire");

    const report = await billing(id, new Date(end.getTime() + 2 * HOUR));
    expect(report.renewalCharges).toBe(1);
    const pending = await prisma.payment.findMany({
      where: { subscriptionId: id, periodStart: end, status: "PENDING" },
    });
    expect(pending).toHaveLength(1);
    expect(pending[0]?.id).not.toBe(first.id);
  });
});

describe("renovação com cartão", () => {
  it("cobra no vencimento com o token guardado e renova na hora", async () => {
    const { id, end } = await activeSubscription("CARD");
    // Cartão não é cobrado antes do vencimento.
    await billing(id, new Date(end.getTime() - DAY));
    expect(await prisma.payment.count({ where: { subscriptionId: id } })).toBe(1);

    const report = await billing(id, new Date(end.getTime() + HOUR));
    expect(report).toMatchObject({ renewalCharges: 1, pastDue: 0 });
    const row = await prisma.subscription.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("ACTIVE");
    expect(row.currentPeriodEnd?.toISOString()).toBe(addBillingMonth(end).toISOString());
    const renewal = await prisma.payment.findFirstOrThrow({
      where: { subscriptionId: id, periodStart: end },
    });
    expect(renewal).toMatchObject({ method: "CARD", status: "CONFIRMED" });
  });

  it("cartão recusado: atrasada, com um Pix para quitar durante a carência", async () => {
    const { fan, id, end } = await activeSubscription("CARD");
    // O cartão guardado passou a ser recusado pelo emissor.
    await prisma.subscription.update({
      where: { id },
      data: { providerPaymentToken: SANDBOX_CARD_TOKENS.decline },
    });

    await billing(id, new Date(end.getTime() + HOUR));
    const payments = await prisma.payment.findMany({
      where: { subscriptionId: id, periodStart: end },
      orderBy: { createdAt: "asc" },
    });
    expect(payments.map((payment) => [payment.method, payment.status])).toEqual([
      ["CARD", "FAILED"],
      ["PIX", "PENDING"],
    ]);
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id } })).status).toBe(
      "PAST_DUE",
    );
    expect(await noticeKinds(id)).toEqual(["ACTIVATED", "PAST_DUE", "RENEWAL_CHARGE_CREATED"]);

    await simulate(fan, payments[1]?.id ?? "", "pay");
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id } })).status).toBe("ACTIVE");
  });
});

describe("cancelar e reativar", () => {
  it("cancela para o fim do período, reativa antes dele, e o período termina encerrada", async () => {
    const { fan, id, end } = await activeSubscription("PIX");
    // Cobrança da renovação já gerada: cancelar também a cancela no provedor.
    await billing(id, new Date(end.getTime() - 2 * DAY));

    const canceled = await api(fan, "POST", `/me/subscriptions/${id}/cancel`);
    expect(canceled.statusCode).toBe(200);
    expect(canceled.json()).toMatchObject({
      status: "CANCELED_AT_PERIOD_END",
      canCancel: false,
      canReactivate: true,
      currentPeriodEnd: end.toISOString(),
    });
    expect(canceled.json().canceledAt).not.toBeNull();
    const pix = await prisma.payment.findFirstOrThrow({
      where: { subscriptionId: id, periodStart: end },
    });
    expect(pix.status).toBe("CANCELED");
    // Cancelar de novo: conflito.
    expect((await api(fan, "POST", `/me/subscriptions/${id}/cancel`)).statusCode).toBe(409);

    const reactivated = await api(fan, "POST", `/me/subscriptions/${id}/reactivate`);
    expect(reactivated.statusCode).toBe(200);
    expect(reactivated.json()).toMatchObject({
      status: "ACTIVE",
      canCancel: true,
      canceledAt: null,
    });
    // Reativada antes do vencimento: o ciclo gera de novo a cobrança da renovação.
    expect((await billing(id, new Date(end.getTime() - DAY))).renewalCharges).toBe(1);

    expect((await api(fan, "POST", `/me/subscriptions/${id}/cancel`)).statusCode).toBe(200);
    const ended = await billing(id, new Date(end.getTime() + HOUR));
    expect(ended.periodEnded).toBe(1);
    const row = await prisma.subscription.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("EXPIRED");
    // Nenhuma cobrança pendente sobrou.
    expect(await prisma.payment.count({ where: { subscriptionId: id, status: "PENDING" } })).toBe(
      0,
    );
    // Depois do fim, não há o que desfazer.
    expect((await api(fan, "POST", `/me/subscriptions/${id}/reactivate`)).statusCode).toBe(409);

    const history = await prisma.subscriptionEvent.findMany({
      where: { subscriptionId: id },
      orderBy: { createdAt: "asc" },
    });
    expect(history.map((event) => event.toStatus)).toEqual([
      "PENDING_PAYMENT",
      "ACTIVE",
      "CANCELED_AT_PERIOD_END",
      "ACTIVE",
      "CANCELED_AT_PERIOD_END",
      "EXPIRED",
    ]);
    const audits = await prisma.auditLog.count({
      where: { resourceId: id, action: "subscription.cancel_requested" },
    });
    expect(audits).toBe(2);
  });

  it("lista as assinaturas do próprio usuário; outra pessoa não cancela (404)", async () => {
    const { fan, id } = await activeSubscription("CARD");
    const list = await api(fan, "GET", "/me/subscriptions");
    expect(list.statusCode).toBe(200);
    expect(list.json().subscriptions.map((item: { id: string }) => item.id)).toEqual([id]);

    const stranger = await verifiedSession();
    expect((await api(stranger, "GET", "/me/subscriptions")).json().subscriptions).toEqual([]);
    expect((await api(stranger, "POST", `/me/subscriptions/${id}/cancel`)).statusCode).toBe(404);
    expect((await api(stranger, "POST", `/me/subscriptions/${id}/reactivate`)).statusCode).toBe(
      404,
    );
    expect((await prisma.subscription.findUniqueOrThrow({ where: { id } })).status).toBe("ACTIVE");
    // Sem token CSRF: recusado.
    const noCsrf = await send({
      method: "POST",
      url: `/v1/me/subscriptions/${id}/cancel`,
      headers: authed(fan.token),
    });
    expect(noCsrf.statusCode).toBe(403);
  });
});

describe("avisos por e-mail", () => {
  it("cada aviso sai uma vez, para o assinante e, quando cabe, para o criador", async () => {
    const { fan, creator, id } = await activeSubscription("CARD");
    expect((await api(fan, "POST", `/me/subscriptions/${id}/cancel`)).statusCode).toBe(200);

    const deps = { prisma, boss, encryptor, config };
    let sent = 0;
    // Outros testes deixam avisos na fila: envia até esgotar.
    for (let round = 0; round < 20; round += 1) {
      const batch = await sendSubscriptionEmails(deps);
      sent += batch;
      if (batch === 0) break;
    }
    expect(sent).toBeGreaterThan(0);
    const notices = await prisma.subscriptionNotice.findMany({ where: { subscriptionId: id } });
    expect(notices.map((notice) => notice.kind).sort()).toEqual(["ACTIVATED", "CANCELED"]);
    expect(notices.every((notice) => notice.emailSentAt !== null)).toBe(true);
    expect(await sendSubscriptionEmails(deps)).toBe(0);

    // O job de e-mail não roda aqui: confere a fila (payload cifrado).
    const fanMails = (await emailsTo((fan as { email: string }).email)).map((mail) => mail.subject);
    expect(fanMails).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/ativa/i),
        expect.stringMatching(/cancelada/i),
      ]),
    );
    const creatorMails = await emailsTo((creator as { email: string }).email);
    expect(creatorMails.length).toBeGreaterThanOrEqual(2);
  });
});
