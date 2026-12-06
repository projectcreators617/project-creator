import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  config,
  creatorSession,
  prisma,
  send,
  setupAuthHarness,
  uniqueIp,
  verifiedSession,
} from "../../test/auth-harness.js";
import {
  SANDBOX_CARD_TOKENS,
  SANDBOX_SIGNATURE_HEADER,
  SandboxPaymentProvider,
} from "../../providers/payments/sandbox-payment-provider.js";
import { creatorLedgerBalances } from "../ledger/ledger.service.js";
import { applyChargeUpdate, createCharge, syncPaymentFromProvider } from "./payments.service.js";
import { processWebhookEvent } from "./webhooks.service.js";

setupAuthHarness();

const WEBHOOK_URL = "/v1/webhooks/payments/sandbox";
const responses: number[] = [];

let provider: SandboxPaymentProvider;

// Depois do beforeAll do harness (que cria o Prisma). Entrega os avisos pelo endpoint HTTP.
beforeAll(() => {
  provider = new SandboxPaymentProvider(
    prisma,
    config.PAYMENTS_SANDBOX_WEBHOOK_SECRET,
    async (raw, headers) => {
      const res = await send({
        method: "POST",
        url: WEBHOOK_URL,
        headers: { ...headers, "x-forwarded-for": uniqueIp() },
        payload: raw,
      });
      responses.push(res.statusCode);
      return res;
    },
  );
});

function deps() {
  return { prisma, provider };
}

async function parties(commissionBasisPoints = 1500) {
  const creator = await creatorSession();
  await prisma.commissionRule.create({
    data: {
      scope: "CREATOR",
      creatorId: creator.creatorId,
      basisPoints: commissionBasisPoints,
      reason: "teste",
      effectiveFrom: new Date(Date.now() - 600_000),
    },
  });
  const payer = await verifiedSession();
  const user = await prisma.user.findUniqueOrThrow({ where: { email: payer.email } });
  return { creatorId: creator.creatorId, payerUserId: user.id };
}

function charge(
  who: { creatorId: string; payerUserId: string },
  overrides: Partial<Parameters<typeof createCharge>[1]> = {},
) {
  return createCharge(deps(), {
    ...who,
    subscriptionId: null,
    amountCents: 1990,
    method: "PIX",
    description: "Assinatura de teste",
    idempotencyKey: `test:${randomUUID()}`,
    ...overrides,
  });
}

async function processAll(eventIds: string[]) {
  const results = [];
  for (const eventId of eventIds) {
    const row = await prisma.webhookEvent.findUniqueOrThrow({
      where: { provider_eventId: { provider: "sandbox", eventId } },
    });
    results.push(await processWebhookEvent(deps(), { webhookEventId: row.id }));
  }
  return results;
}

describe("Pix no simulador", () => {
  it("cria pendente, e o aviso de pago confirma, grava a taxa real e lança no ledger", async () => {
    const who = await parties();
    const payment = await charge(who);
    expect(payment).toMatchObject({
      status: "PENDING",
      isTest: true,
      provider: "sandbox",
      method: "PIX",
    });
    expect(payment.providerChargeId).toMatch(/^sbx_ch_/);
    expect(payment.pixCopyPaste).toContain("SANDBOX-PIX-NAO-PAGA-NADA");
    const hours = ((payment.expiresAt?.getTime() ?? 0) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);

    const [eventId = ""] = await provider.simulate(payment.providerChargeId ?? "", "pay");
    expect(responses.at(-1)).toBe(200);
    const stored = await prisma.webhookEvent.findUniqueOrThrow({
      where: { provider_eventId: { provider: "sandbox", eventId } },
    });
    expect(stored).toMatchObject({ status: "RECEIVED", type: "charge.paid" });
    // O processamento foi para a fila na mesma transação.
    const jobs = await prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) FROM pgboss.job
      WHERE name = 'payment-webhook' AND data->>'webhookEventId' = ${stored.id}`;
    expect(Number(jobs[0]?.count)).toBe(1);

    expect(await processAll([eventId])).toEqual(["PROCESSED"]);
    const confirmed = await prisma.payment.findUniqueOrThrow({
      where: { id: payment.id },
      include: { ledgerTransaction: { include: { revenueSplit: true } } },
    });
    // Taxa fictícia do simulador: 0,99% de 19,90 = 19 centavos (para baixo).
    expect(confirmed).toMatchObject({
      status: "CONFIRMED",
      providerFeeCents: 19,
      lateConfirmation: false,
    });
    expect(confirmed.ledgerTransaction?.revenueSplit).toMatchObject({
      grossCents: 1990,
      providerFeeCents: 19,
      commissionCents: 298,
      creatorNetCents: 1673,
    });
    expect(await creatorLedgerBalances(prisma, who.creatorId)).toMatchObject({
      pendingCents: 1673,
    });
    const audit = await prisma.auditLog.findFirst({
      where: { resourceType: "Payment", resourceId: payment.id },
    });
    expect(audit).toMatchObject({ action: "payment.confirmed", actorType: "SYSTEM" });
  });

  it("aviso duplicado é guardado e aplicado uma vez só", async () => {
    const who = await parties();
    const payment = await charge(who);
    const before = responses.length;
    const ids = await provider.simulate(payment.providerChargeId ?? "", "pay_duplicate");
    expect(ids[0]).toBe(ids[1]);
    expect(responses.slice(before)).toEqual([200, 200]);
    expect(
      await prisma.webhookEvent.count({ where: { provider: "sandbox", eventId: ids[0] ?? "" } }),
    ).toBe(1);
    expect(await processAll([ids[0] ?? ""])).toEqual(["PROCESSED"]);
    expect(await processAll([ids[0] ?? ""])).toEqual(["ALREADY_DONE"]);
    expect(await prisma.ledgerTransaction.count({ where: { payment: { id: payment.id } } })).toBe(
      1,
    );
  });

  it("aviso fora de ordem não volta o estado (nas duas ordens de processamento)", async () => {
    const who = await parties();
    const first = await charge(who);
    const [paid = "", oldPending = ""] = await provider.simulate(
      first.providerChargeId ?? "",
      "pay_out_of_order",
    );
    expect(await processAll([paid, oldPending])).toEqual(["PROCESSED", "IGNORED"]);
    const ignored = await prisma.webhookEvent.findFirstOrThrow({ where: { eventId: oldPending } });
    expect(ignored.note).toMatch(/mais antigo/);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: first.id } })).status).toBe(
      "CONFIRMED",
    );

    const second = await charge(who);
    const [paid2 = "", oldPending2 = ""] = await provider.simulate(
      second.providerChargeId ?? "",
      "pay_out_of_order",
    );
    expect(await processAll([oldPending2, paid2])).toEqual(["IGNORED", "PROCESSED"]);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: second.id } })).status).toBe(
      "CONFIRMED",
    );
  });

  it("processar o mesmo aviso em paralelo aplica uma vez", async () => {
    const who = await parties();
    const payment = await charge(who);
    const [eventId = ""] = await provider.simulate(payment.providerChargeId ?? "", "pay");
    const row = await prisma.webhookEvent.findFirstOrThrow({ where: { eventId } });
    const results = await Promise.all(
      Array.from({ length: 4 }, () => processWebhookEvent(deps(), { webhookEventId: row.id })),
    );
    expect(results.filter((result) => result === "PROCESSED")).toHaveLength(1);
    expect(await creatorLedgerBalances(prisma, who.creatorId)).toMatchObject({
      pendingCents: 1673,
    });
  });

  it("expirado que depois é pago: dinheiro registrado e marcado como fora de hora", async () => {
    const who = await parties();
    const payment = await charge(who);
    const [expired = ""] = await provider.simulate(payment.providerChargeId ?? "", "expire");
    expect(await processAll([expired])).toEqual(["PROCESSED"]);
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe(
      "EXPIRED",
    );

    // O provedor informa o pagamento depois do prazo (Pix pago no último segundo).
    const late = await provider.getCharge(payment.providerChargeId ?? "");
    const outcome = await prisma.$transaction((tx) =>
      applyChargeUpdate(tx, {
        provider: "sandbox",
        charge: { ...late, status: "PAID", feeCents: 19, updatedAt: new Date() },
        occurredAt: new Date(),
        source: "provider_query",
      }),
    );
    expect(outcome).toMatchObject({
      kind: "applied",
      from: "EXPIRED",
      to: "CONFIRMED",
      late: true,
    });
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).toMatchObject({
      status: "CONFIRMED",
      lateConfirmation: true,
    });
  });

  it("valor divergente nunca é aplicado", async () => {
    const who = await parties();
    const payment = await charge(who);
    const current = await provider.getCharge(payment.providerChargeId ?? "");
    const outcome = await prisma.$transaction((tx) =>
      applyChargeUpdate(tx, {
        provider: "sandbox",
        charge: { ...current, status: "PAID", feeCents: 10, amountCents: 1 },
        occurredAt: new Date(),
        source: "webhook",
      }),
    );
    expect(outcome).toMatchObject({ kind: "ignored", reason: expect.stringMatching(/divergente/) });
    expect((await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe(
      "PENDING",
    );
  });

  it("mesma chave de idempotência devolve a mesma cobrança, sem cobrar de novo", async () => {
    const who = await parties();
    const idempotencyKey = `test:${randomUUID()}`;
    const [a, b] = await Promise.all([
      charge(who, { idempotencyKey }),
      charge(who, { idempotencyKey }).catch(() => null),
    ]);
    const again = await charge(who, { idempotencyKey });
    expect(again.id).toBe(a?.id ?? b?.id);
    expect(await prisma.payment.count({ where: { idempotencyKey } })).toBe(1);
    expect(await prisma.sandboxCharge.count({ where: { externalReference: again.id } })).toBe(1);
  });
});

describe("cartão no simulador", () => {
  it("aprovado confirma na resposta do provedor; recusado fica recusado; token estranho falha", async () => {
    const who = await parties();
    const approved = await charge(who, { method: "CARD", cardToken: SANDBOX_CARD_TOKENS.approve });
    // Cartão: 3,99% de 19,90 (79) + 0,39 = 118.
    expect(approved).toMatchObject({ status: "CONFIRMED", providerFeeCents: 118 });
    expect(approved.expiresAt).toBeNull();

    const declined = await charge(who, { method: "CARD", cardToken: SANDBOX_CARD_TOKENS.decline });
    expect(declined).toMatchObject({ status: "FAILED", failureReason: expect.any(String) });

    const unknown = await charge(who, { method: "CARD", cardToken: "4111111111111111" });
    expect(unknown).toMatchObject({ status: "FAILED", providerChargeId: null });
  });

  it("pendente é confirmado pela consulta ao provedor quando o aviso não chega", async () => {
    const who = await parties();
    const payment = await charge(who, { method: "CARD", cardToken: SANDBOX_CARD_TOKENS.pending });
    expect(payment.status).toBe("PENDING");
    // Muda só do lado do provedor, sem enviar aviso.
    await prisma.sandboxCharge.update({
      where: { id: payment.providerChargeId ?? "" },
      data: { status: "PAID" },
    });
    const outcome = await syncPaymentFromProvider(deps(), payment.id);
    expect(outcome).toMatchObject({ kind: "applied", to: "CONFIRMED" });
    expect(await syncPaymentFromProvider(deps(), payment.id)).toMatchObject({ kind: "ignored" });
  });
});

describe("endpoint de avisos", () => {
  function post(raw: string, headers: Record<string, string>, provider = "sandbox") {
    return send({
      method: "POST",
      url: `/v1/webhooks/payments/${provider}`,
      headers: { "content-type": "application/json", "x-forwarded-for": uniqueIp(), ...headers },
      payload: raw,
    });
  }

  const body = JSON.stringify({
    id: `evt_sbx_${randomUUID()}`,
    type: "charge.paid",
    occurredAt: new Date().toISOString(),
    data: { charge: null },
  });

  it("recusa assinatura inválida, ausente, adulterada ou velha, e registra a recusa", async () => {
    const before = await prisma.webhookEvent.count({ where: { status: "REJECTED" } });
    const valid = provider.sign(body);
    const tampered = body.replace("charge.paid", "charge.failed");
    const old = provider.sign(body, Math.floor(Date.now() / 1000) - 3600);
    const wrongSecret = new SandboxPaymentProvider(prisma, "x".repeat(40)).sign(body);
    for (const [raw, headers] of [
      [body, {}],
      [tampered, valid],
      [body, old],
      [body, wrongSecret],
      [body, { [SANDBOX_SIGNATURE_HEADER]: "t=1,v1=abc" }],
    ] as const) {
      const res = await post(raw, headers);
      expect(res.statusCode).toBe(401);
    }
    expect(await prisma.webhookEvent.count({ where: { status: "REJECTED" } })).toBe(before + 5);
  });

  it("aceita aviso válido de tipo não tratado e o marca como ignorado", async () => {
    const res = await post(body, provider.sign(body));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ received: true });
    const id = (JSON.parse(body) as { id: string }).id;
    expect(await processAll([id])).toEqual(["IGNORED"]);
  });

  it("provedor desconhecido responde 404 e corpo grande é recusado", async () => {
    expect((await post(body, provider.sign(body), "outro")).statusCode).toBe(404);
    const big = JSON.stringify({ filler: "x".repeat(70 * 1024) });
    expect((await post(big, provider.sign(big))).statusCode).toBe(413);
  });
});
