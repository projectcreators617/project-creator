import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  authed,
  boss,
  config,
  creatorSession,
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
import { addBillingMonth } from "./subscription-state.js";
import { expireStalePendingSubscriptions } from "./subscriptions.service.js";

setupAuthHarness();

type Session = { token: string; csrf: string };

/** Provedor só para ler e processar avisos já guardados (sem entrega). */
function processor() {
  return {
    prisma,
    boss,
    provider: new SandboxPaymentProvider(prisma, config.PAYMENTS_SANDBOX_WEBHOOK_SECRET, null),
  };
}

/** Criador verificado e à venda, com dois planos. */
async function sellingCreator() {
  const creator = await creatorSession();
  await prisma.creatorProfile.update({
    where: { id: creator.creatorId },
    data: { status: "ACTIVE", kycApprovedAt: new Date() },
  });
  const plan = async (name: string, amountCents: number, position: number) =>
    prisma.plan.create({
      data: {
        creatorId: creator.creatorId,
        name,
        benefits: ["Posts exclusivos"],
        position,
        prices: { create: { amountCents } },
      },
    });
  return { creator, basic: await plan("Apoio", 990, 0), full: await plan("Completo", 2490, 1) };
}

function checkout(session: Session, body: Record<string, unknown>, key: string = randomUUID()) {
  return send({
    method: "POST",
    url: "/v1/checkout",
    headers: { ...authed(session.token, session.csrf), "idempotency-key": key },
    payload: body,
  });
}

function summary(session: Session, planId: string) {
  return send({
    method: "GET",
    url: `/v1/checkout/plans/${planId}`,
    headers: authed(session.token),
  });
}

function subscription(session: Session, id: string) {
  return send({
    method: "GET",
    url: `/v1/me/subscriptions/${id}`,
    headers: authed(session.token),
  });
}

/** Pede ao simulador e processa os avisos gerados (o worker não roda nos testes). */
async function simulate(session: Session, paymentId: string, scenario: string) {
  const res = await send({
    method: "POST",
    url: `/v1/sandbox/payments/${paymentId}/simulate`,
    headers: authed(session.token, session.csrf),
    payload: { scenario },
  });
  if (res.statusCode !== 202) return res;
  const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
  const events = await prisma.webhookEvent.findMany({
    where: { provider: "sandbox", status: "RECEIVED" },
    orderBy: { receivedAt: "asc" },
  });
  for (const event of events) {
    if (JSON.stringify(event.payload).includes(payment.providerChargeId ?? "-")) {
      await processWebhookEvent(processor(), { webhookEventId: event.id });
    }
  }
  return res;
}

async function publishedPost(
  creatorId: string,
  visibility: "PUBLIC" | "ALL_SUBSCRIBERS" | "PLANS",
  planIds: string[] = [],
) {
  return prisma.post.create({
    data: {
      creatorId,
      status: "PUBLISHED",
      publishedAt: new Date(Date.now() - 60_000),
      visibility,
      title: `Post ${visibility}`,
      bodySource: "Conteúdo",
      bodyHtml: "<p>Conteúdo</p>",
      plans: { create: planIds.map((planId) => ({ planId })) },
    },
  });
}

function readPost(session: Session | null, id: string) {
  return send({
    method: "GET",
    url: `/v1/posts/${id}`,
    ...(session ? { headers: authed(session.token) } : {}),
  });
}

describe("checkout com Pix", () => {
  it("assinatura só fica ativa quando o aviso de pagamento chega, e então libera os posts", async () => {
    const { creator, basic, full } = await sellingCreator();
    const fan = await verifiedSession();
    const forAll = await publishedPost(creator.creatorId, "ALL_SUBSCRIBERS");
    const forBasic = await publishedPost(creator.creatorId, "PLANS", [basic.id]);
    const forFull = await publishedPost(creator.creatorId, "PLANS", [full.id]);

    const info = await summary(fan, basic.id);
    expect(info.statusCode).toBe(200);
    expect(info.json()).toMatchObject({
      plan: { id: basic.id, priceCents: 990, interval: "MONTHLY" },
      creator: { handle: creator.handle, publicName: "Criador Teste" },
      blocker: null,
      sandbox: true,
      policy: { firstChargeRefundDays: 7, pixExpiryHours: 24 },
    });

    const res = await checkout(fan, { planId: basic.id, method: "PIX" });
    expect(res.statusCode).toBe(201);
    const started = res.json();
    expect(started).toMatchObject({
      status: "PENDING_PAYMENT",
      amountCents: 990,
      currentPeriodEnd: null,
      payment: { status: "PENDING", method: "PIX", amountCents: 990 },
    });
    expect(started.payment.pixCopyPaste).toContain("SANDBOX-PIX-NAO-PAGA-NADA");

    // Pendente: nada liberado.
    expect((await readPost(fan, forAll.id)).json().locked).toBe(true);

    expect((await simulate(fan, started.payment.id, "pay")).statusCode).toBe(202);
    const active = (await subscription(fan, started.id)).json();
    expect(active).toMatchObject({ status: "ACTIVE", payment: { status: "CONFIRMED" } });
    const row = await prisma.subscription.findUniqueOrThrow({ where: { id: started.id } });
    expect(row.currentPeriodStart).not.toBeNull();
    expect(row.currentPeriodEnd?.toISOString()).toBe(
      addBillingMonth(row.currentPeriodStart ?? new Date()).toISOString(),
    );
    expect(row.activatedAt).toEqual(row.currentPeriodStart);

    // Ativa no plano básico: vê "todos os assinantes" e o post do básico, não o do completo.
    expect((await readPost(fan, forAll.id)).json()).toMatchObject({ locked: false });
    expect((await readPost(fan, forBasic.id)).json()).toMatchObject({ locked: false });
    const other = (await readPost(fan, forFull.id)).json();
    expect(other).toMatchObject({ locked: true, bodyHtml: null });
    expect(other.plans).toEqual([{ id: full.id, name: "Completo" }]);
    // Visitante continua sem acesso; o criador vê tudo.
    expect((await readPost(null, forBasic.id)).json().locked).toBe(true);
    expect((await readPost(creator, forFull.id)).json().locked).toBe(false);

    const history = await prisma.subscriptionEvent.findMany({
      where: { subscriptionId: started.id },
      orderBy: { createdAt: "asc" },
    });
    expect(history.map((event) => [event.fromStatus, event.toStatus, event.source])).toEqual([
      [null, "PENDING_PAYMENT", "USER"],
      ["PENDING_PAYMENT", "ACTIVE", "PAYMENT"],
    ]);
    expect(history[1]?.sourceId).toBe(started.payment.id);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "subscription.active", resourceId: started.id },
    });
    expect(audit).not.toBeNull();

    // Já assina: nova tentativa no mesmo criador é recusada, e o resumo avisa.
    expect((await summary(fan, full.id)).json()).toMatchObject({
      blocker: "exists",
      existingSubscriptionId: started.id,
    });
    const again = await checkout(fan, { planId: full.id, method: "PIX" });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe("subscription_exists");
  });

  it("Pix expirado encerra a assinatura e libera um novo checkout", async () => {
    const { basic } = await sellingCreator();
    const fan = await verifiedSession();
    const started = (await checkout(fan, { planId: basic.id, method: "PIX" })).json();
    expect((await simulate(fan, started.payment.id, "expire")).statusCode).toBe(202);
    expect((await subscription(fan, started.id)).json()).toMatchObject({
      status: "EXPIRED",
      payment: { status: "EXPIRED", pixCopyPaste: null },
    });
    const ended = await prisma.subscription.findUniqueOrThrow({ where: { id: started.id } });
    expect(ended.endedAt).not.toBeNull();
    // Pix não é "recusado": o simulador recusa o cenário.
    const retry = (await checkout(fan, { planId: basic.id, method: "PIX" })).json();
    expect(retry.status).toBe("PENDING_PAYMENT");
    expect((await simulate(fan, retry.payment.id, "fail")).statusCode).toBe(409);
  });

  it("pagamento repetido com a mesma chave não cria outra assinatura nem outra cobrança", async () => {
    const { basic } = await sellingCreator();
    const fan = await verifiedSession();
    const key = randomUUID();
    const first = await checkout(fan, { planId: basic.id, method: "PIX" }, key);
    const second = await checkout(fan, { planId: basic.id, method: "PIX" }, key);
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(second.headers["idempotent-replayed"]).toBe("true");
    expect(second.json().id).toBe(first.json().id);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: fan.email } });
    expect(await prisma.payment.count({ where: { payerUserId: user.id } })).toBe(1);
  });
});

describe("checkout com cartão do simulador", () => {
  it("aprovado ativa na hora; recusado encerra e deixa tentar de novo", async () => {
    const { creator, basic } = await sellingCreator();
    const fan = await verifiedSession();
    const declined = await checkout(fan, {
      planId: basic.id,
      method: "CARD",
      cardToken: SANDBOX_CARD_TOKENS.decline,
    });
    expect(declined.json()).toMatchObject({
      status: "EXPIRED",
      payment: { status: "FAILED" },
    });
    const approved = await checkout(fan, {
      planId: basic.id,
      method: "CARD",
      cardToken: SANDBOX_CARD_TOKENS.approve,
    });
    expect(approved.json()).toMatchObject({ status: "ACTIVE", payment: { status: "CONFIRMED" } });
    const post = await publishedPost(creator.creatorId, "ALL_SUBSCRIBERS");
    expect((await readPost(fan, post.id)).json().locked).toBe(false);
  });

  it("cartão exige token", async () => {
    const { basic } = await sellingCreator();
    const fan = await verifiedSession();
    const res = await checkout(fan, { planId: basic.id, method: "CARD" });
    expect(res.statusCode).toBe(400);
  });
});

describe("quem pode assinar", () => {
  it("criador não assina o próprio perfil (API e banco)", async () => {
    const { creator, basic } = await sellingCreator();
    expect((await summary(creator, basic.id)).json().blocker).toBe("self");
    const res = await checkout(creator, { planId: basic.id, method: "PIX" });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe("subscription_self");
    const price = await prisma.planPrice.findFirstOrThrow({ where: { planId: basic.id } });
    await expect(
      prisma.subscription.create({
        data: {
          subscriberUserId: creator.userId,
          creatorId: creator.creatorId,
          planId: basic.id,
          planPriceId: price.id,
          amountCents: price.amountCents,
          method: "PIX",
          isTest: true,
        },
      }),
    ).rejects.toThrow(/assina a si mesmo/);
  });

  it("plano inativo ou criador sem verificação: fora de venda", async () => {
    const { creator, basic, full } = await sellingCreator();
    const fan = await verifiedSession();
    await prisma.plan.update({ where: { id: full.id }, data: { status: "INACTIVE" } });
    expect((await summary(fan, full.id)).statusCode).toBe(404);
    const inactive = await checkout(fan, { planId: full.id, method: "PIX" });
    expect(inactive.statusCode).toBe(409);
    expect(inactive.json().code).toBe("plan_unavailable");

    await prisma.creatorProfile.update({
      where: { id: creator.creatorId },
      data: { kycApprovedAt: null },
    });
    expect((await checkout(fan, { planId: basic.id, method: "PIX" })).statusCode).toBe(409);
  });

  it("assinatura e simulação de outra pessoa respondem 404", async () => {
    const { basic } = await sellingCreator();
    const fan = await verifiedSession();
    const stranger = await verifiedSession();
    const started = (await checkout(fan, { planId: basic.id, method: "PIX" })).json();
    expect((await subscription(stranger, started.id)).statusCode).toBe(404);
    expect((await simulate(stranger, started.payment.id, "pay")).statusCode).toBe(404);
    expect((await subscription(fan, started.id)).json().status).toBe("PENDING_PAYMENT");
  });

  it("sem sessão: 401", async () => {
    const { basic } = await sellingCreator();
    const res = await send({ method: "GET", url: `/v1/checkout/plans/${basic.id}` });
    expect(res.statusCode).toBe(401);
  });
});

describe("prazo da primeira cobrança", () => {
  it("o job cancela a cobrança no provedor e encerra a assinatura; rodar de novo não muda nada", async () => {
    const { basic } = await sellingCreator();
    const fan = await verifiedSession();
    const started = (await checkout(fan, { planId: basic.id, method: "PIX" })).json();
    const deps = processor();
    const later = new Date(Date.now() + 25 * 3_600_000);
    expect(await expireStalePendingSubscriptions(deps, later)).toBeGreaterThanOrEqual(1);
    expect((await subscription(fan, started.id)).json()).toMatchObject({
      status: "EXPIRED",
      payment: { status: "CANCELED" },
    });
    const charge = await prisma.sandboxCharge.findFirstOrThrow({
      where: { externalReference: started.payment.id },
    });
    expect(charge.status).toBe("CANCELED");
    await expireStalePendingSubscriptions(deps, later);
    expect(await prisma.subscriptionEvent.count({ where: { subscriptionId: started.id } })).toBe(2);
  });

  it("dentro do prazo, nada acontece", async () => {
    const { basic } = await sellingCreator();
    const fan = await verifiedSession();
    const started = (await checkout(fan, { planId: basic.id, method: "PIX" })).json();
    await expireStalePendingSubscriptions(processor());
    expect((await subscription(fan, started.id)).json().status).toBe("PENDING_PAYMENT");
  });
});

describe("posts por plano", () => {
  it("o criador escolhe planos próprios; sem plano ou com plano alheio é recusado", async () => {
    const { creator, basic } = await sellingCreator();
    const other = await sellingCreator();
    const base = {
      title: "Só para o plano",
      body: "Texto",
      visibility: "PLANS",
      rating: "GENERAL",
      previewTitle: null,
      previewText: null,
      previewImageId: null,
      mediaIds: [],
    };
    const post = (planIds: string[]) =>
      send({
        method: "POST",
        url: "/v1/me/posts",
        headers: authed(creator.token, creator.csrf),
        payload: { ...base, planIds },
      });
    const empty = await post([]);
    expect(empty.statusCode).toBe(400);
    expect(empty.json().errors[0].field).toBe("body.planIds");
    expect((await post([other.basic.id])).statusCode).toBe(400);
    const ok = await post([basic.id]);
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ visibility: "PLANS", planIds: [basic.id] });
    // O banco também recusa ligar o post a plano de outro criador.
    await expect(
      prisma.postPlan.create({ data: { postId: ok.json().id, planId: other.full.id } }),
    ).rejects.toThrow(/não é do criador/);
  });
});
