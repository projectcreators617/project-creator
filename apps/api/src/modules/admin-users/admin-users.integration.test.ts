import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  adminSession,
  authed,
  creatorSession,
  prisma,
  send,
  setupAuthHarness,
  verifiedSession,
} from "../../test/auth-harness.js";
import { SANDBOX_CARD_TOKENS } from "../../providers/payments/sandbox-payment-provider.js";

setupAuthHarness();

type Session = { token: string; csrf: string };
const REASON = "Violação da política de conteúdo";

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

async function creatorWithSubscriber() {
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
  const fan = await verifiedSession();
  const res = await call(fan, "POST", "/checkout", {
    planId: plan.id,
    method: "CARD",
    cardToken: SANDBOX_CARD_TOKENS.approve,
  });
  expect(res.statusCode).toBe(201);
  return { creator, plan, fan, subscriptionId: res.json().id as string };
}

describe("usuários e criadores no painel (§4.4, D53, ADR 0029)", () => {
  it("moderação suspende criador: sessões encerradas, sem renovação, assinante mantém acesso; reativar devolve", async () => {
    const moderator = await adminSession("ADMIN", ["MODERATOR"]);
    const { creator, plan, fan, subscriptionId } = await creatorWithSubscriber();
    const stranger = await verifiedSession();

    const found = await call(moderator, "GET", `/admin/users?q=@${creator.handle}`);
    expect(found.statusCode).toBe(200);
    expect(found.json().items).toEqual([
      expect.objectContaining({
        id: creator.userId,
        creator: { handle: creator.handle, status: "ACTIVE" },
      }),
    ]);

    const suspend = await call(moderator, "POST", `/admin/users/${creator.userId}/status`, {
      status: "SUSPENDED",
      reason: REASON,
    });
    expect(suspend.statusCode).toBe(200);
    expect(suspend.json()).toMatchObject({
      status: "SUSPENDED",
      creator: { status: "SUSPENDED", activeSubscribers: 1 },
      history: [{ from: "ACTIVE", to: "SUSPENDED", reason: REASON }],
    });

    // Sessão do criador encerrada.
    expect((await call(creator, "GET", "/auth/session")).statusCode).toBe(401);
    // D53: sem renovação, acesso até o fim do período; sem novas assinaturas.
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    expect(sub.status).toBe("CANCELED_AT_PERIOD_END");
    expect((await call(fan, "GET", `/creators/${creator.handle}/posts`)).statusCode).toBe(200);
    expect((await call(stranger, "GET", `/creators/${creator.handle}/posts`)).statusCode).toBe(404);
    const newSub = await call(stranger, "POST", "/checkout", {
      planId: plan.id,
      method: "CARD",
      cardToken: SANDBOX_CARD_TOKENS.approve,
    });
    expect(newSub.statusCode).not.toBe(201);

    const again = await call(moderator, "POST", `/admin/users/${creator.userId}/status`, {
      status: "SUSPENDED",
      reason: REASON,
    });
    expect(again.statusCode).toBe(409);

    const reactivate = await call(moderator, "POST", `/admin/users/${creator.userId}/status`, {
      status: "ACTIVE",
      reason: "Recurso aceito pela moderação",
    });
    expect(reactivate.json()).toMatchObject({ status: "ACTIVE", creator: { status: "ACTIVE" } });
    expect(
      await prisma.auditLog.count({
        where: { action: "admin.user.status.updated", resourceId: creator.userId },
      }),
    ).toBe(2);
  });

  it("limites: suporte não decide, ninguém altera a si mesmo ou super administrador, banimento só o super administrador desfaz", async () => {
    const support = await adminSession("ADMIN", ["SUPPORT"]);
    const moderator = await adminSession("ADMIN", ["MODERATOR"]);
    const otherModerator = await adminSession("ADMIN", ["MODERATOR"]);
    const superAdmin = await adminSession("SUPER_ADMIN");
    const user = await verifiedSession();
    const idOf = async (email: string) =>
      (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
    const status = (s: Session, email: string, value: string) =>
      idOf(email).then((id) =>
        call(s, "POST", `/admin/users/${id}/status`, { status: value, reason: REASON }),
      );

    expect((await call(support, "GET", `/admin/users/${await idOf(user.email)}`)).statusCode).toBe(
      200,
    );
    expect((await status(support, user.email, "SUSPENDED")).statusCode).toBe(403);
    expect((await status(moderator, moderator.email, "SUSPENDED")).statusCode).toBe(409);
    expect((await status(moderator, superAdmin.email, "SUSPENDED")).statusCode).toBe(409);
    expect((await status(moderator, otherModerator.email, "SUSPENDED")).statusCode).toBe(403);

    expect((await status(moderator, user.email, "BANNED")).statusCode).toBe(200);
    expect((await status(moderator, user.email, "ACTIVE")).statusCode).toBe(403);
    expect((await status(superAdmin, user.email, "ACTIVE")).statusCode).toBe(200);
  });
});
