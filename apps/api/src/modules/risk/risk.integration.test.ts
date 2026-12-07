import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  authed,
  creatorSession,
  prisma,
  send,
  setupAuthHarness,
  verifiedSession,
} from "../../test/auth-harness.js";
import { SANDBOX_CARD_TOKENS } from "../../providers/payments/sandbox-payment-provider.js";
import { runRiskScan } from "./risk.service.js";

setupAuthHarness();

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
  return { creator, plan };
}

function checkout(fan: { token: string; csrf: string }, planId: string, method: "PIX" | "CARD") {
  return send({
    method: "POST",
    url: "/v1/checkout",
    headers: { ...authed(fan.token, fan.csrf), "idempotency-key": randomUUID() },
    payload: {
      planId,
      method,
      ...(method === "CARD" ? { cardToken: SANDBOX_CARD_TOKENS.decline } : {}),
    },
  });
}

describe("antifraude básico (§10.4)", () => {
  it("recusas demais bloqueiam o cartão por uma hora (Pix continua) e geram um alerta", async () => {
    const { plan } = await sellingPlan();
    const fan = await verifiedSession();
    for (let i = 0; i < 5; i += 1) {
      expect((await checkout(fan, plan.id, "CARD")).statusCode).toBe(201);
    }
    const blocked = await checkout(fan, plan.id, "CARD");
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().detail ?? blocked.json().title).toContain("Muitos cartões recusados");
    expect((await checkout(fan, plan.id, "PIX")).statusCode).toBe(201);

    const fanId = (await prisma.user.findUniqueOrThrow({ where: { email: fan.email } })).id;
    await runRiskScan(prisma);
    await runRiskScan(prisma);
    const alerts = await prisma.reconciliationIssue.findMany({
      where: { kind: "CARD_DECLINES", dedupeKey: { startsWith: `declines:${fanId}:` } },
    });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.details).toMatchObject({ userId: fanId, declines: 5 });
  });

  it("muitas contas novas assinando o mesmo criador num dia geram alerta", async () => {
    const { creator, plan } = await sellingPlan();
    for (let i = 0; i < 5; i += 1) {
      const fan = await verifiedSession();
      expect((await checkout(fan, plan.id, "PIX")).statusCode).toBe(201);
    }
    await runRiskScan(prisma);
    const alerts = await prisma.reconciliationIssue.findMany({
      where: {
        kind: "NEW_ACCOUNT_SUBSCRIPTIONS",
        dedupeKey: { startsWith: `new-accounts:${creator.creatorId}:` },
      },
    });
    expect(alerts).toHaveLength(1);
  });
});
