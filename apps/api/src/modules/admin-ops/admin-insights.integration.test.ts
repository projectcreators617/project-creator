import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SANDBOX_CARD_TOKENS } from "../../providers/payments/sandbox-payment-provider.js";
import {
  adminSession,
  authed,
  creatorSession,
  prisma,
  send,
  setupAuthHarness,
  verifiedSession,
} from "../../test/auth-harness.js";

setupAuthHarness();

type Session = { token: string; csrf: string };

function call(s: Session, method: "GET" | "POST", url: string, payload?: object) {
  return send({
    method,
    url: `/v1${url}`,
    headers: {
      ...authed(s.token, method === "POST" ? s.csrf : undefined),
      ...(url === "/checkout" ? { "idempotency-key": randomUUID() } : {}),
    },
    ...(payload ? { payload } : {}),
  });
}

describe("métricas e auditoria da administração (§12, ADR 0032)", () => {
  it("métricas por criador: dados de teste só entram quando pedidos", async () => {
    const support = await adminSession("ADMIN", ["SUPPORT"]);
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
    const fan = await verifiedSession();
    const res = await call(fan, "POST", "/checkout", {
      planId: plan.id,
      method: "CARD",
      cardToken: SANDBOX_CARD_TOKENS.approve,
    });
    expect(res.statusCode).toBe(201);

    const base = `/admin/metrics?days=30&creator=@${creator.handle}`;
    const withTest = await call(support, "GET", `${base}&includeTest=true`);
    expect(withTest.statusCode).toBe(200);
    const split = await prisma.revenueSplit.findFirstOrThrow({
      where: { creatorId: creator.creatorId },
    });
    expect(withTest.json()).toMatchObject({
      creator: { handle: creator.handle },
      includesTest: true,
      activeSubscribers: 1,
      newSubscriptions: 1,
      cancellations: 0,
      mrrCents: 2000,
      gmvCents: 2000,
      creatorNetCents: split.creatorNetCents,
      platformRevenueCents: split.commissionCents,
      arpuCents: 2000,
      activeCreators: null,
    });
    const withoutTest = await call(support, "GET", base);
    expect(withoutTest.json()).toMatchObject({
      includesTest: false,
      activeSubscribers: 0,
      gmvCents: 0,
      arpuCents: null,
    });
    const global = await call(support, "GET", "/admin/metrics?days=7");
    expect(global.json().activeCreators).toEqual(expect.any(Number));
    expect((await call(support, "GET", "/admin/metrics?creator=ninguem_aqui")).statusCode).toBe(
      404,
    );
  });

  it("auditoria: só super administrador, com filtro por ação e quem fez", async () => {
    const support = await adminSession("ADMIN", ["SUPPORT"]);
    const superAdmin = await adminSession("SUPER_ADMIN");
    const user = await verifiedSession();
    const grant = await send({
      method: "PUT",
      url: "/v1/admin/staff",
      headers: authed(superAdmin.token, superAdmin.csrf),
      payload: { email: user.email, adminRoles: ["SUPPORT"], reason: "Entrou no atendimento" },
    });
    expect(grant.statusCode).toBe(200);

    expect((await call(support, "GET", "/admin/audit")).statusCode).toBe(403);
    const res = await call(
      superAdmin,
      "GET",
      `/admin/audit?action=admin.staff&actorEmail=${encodeURIComponent(superAdmin.email)}`,
    );
    expect(res.statusCode).toBe(200);
    expect(res.json().items).toEqual([
      expect.objectContaining({
        action: "admin.staff.updated",
        actor: expect.objectContaining({ email: superAdmin.email }),
        after: expect.objectContaining({ adminRoles: ["SUPPORT"] }),
      }),
    ]);
  });
});
