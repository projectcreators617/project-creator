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

setupAuthHarness();

type Session = { token: string; csrf: string };

function plan(overrides: Record<string, unknown> = {}) {
  return {
    name: "Apoiador",
    description: "Acesso aos bastidores.",
    benefits: ["Posts exclusivos", "Bastidores semanais"],
    priceCents: 1990,
    ...overrides,
  };
}

function createPlan(
  session: Session,
  overrides: Record<string, unknown> = {},
  idempotencyKey: string | null = randomUUID(),
) {
  return send({
    method: "POST",
    url: "/v1/me/plans",
    headers: {
      ...authed(session.token, session.csrf),
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
    },
    payload: plan(overrides),
  });
}

function action(session: Session, id: string, path: "activate" | "deactivate") {
  return send({
    method: "POST",
    url: `/v1/me/plans/${id}/${path}`,
    headers: authed(session.token, session.csrf),
  });
}

async function sellable(creator: Awaited<ReturnType<typeof creatorSession>>) {
  await prisma.creatorProfile.update({
    where: { id: creator.creatorId },
    data: { status: "ACTIVE", kycApprovedAt: new Date() },
  });
}

describe("planos do criador", () => {
  it("cria plano com preço em centavos, auditoria e limites da configuração", async () => {
    const creator = await creatorSession();
    const res = await createPlan(creator);
    expect(res.statusCode).toBe(201);
    const created = res.json();
    expect(created).toMatchObject({
      name: "Apoiador",
      status: "ACTIVE",
      position: 0,
      benefits: ["Posts exclusivos", "Bastidores semanais"],
      price: { amountCents: 1990, currency: "BRL", interval: "MONTHLY" },
    });
    const audit = await prisma.auditLog.findFirst({
      where: { action: "plan.created", resourceId: created.id },
    });
    expect(audit?.after).toMatchObject({ priceCents: 1990 });

    const list = await send({ method: "GET", url: "/v1/me/plans", headers: authed(creator.token) });
    expect(list.headers["cache-control"]).toBe("private, no-store");
    expect(list.json().limits).toEqual({
      priceMinCents: 500,
      priceMaxCents: 100_000,
      maxActivePlans: 5,
    });
  });

  it("recusa preço fora de D37, centavos fracionados e texto inválido", async () => {
    const creator = await creatorSession();
    for (const priceCents of [499, 100_001]) {
      const res = await createPlan(creator, { priceCents });
      expect(res.statusCode).toBe(400);
      expect(res.json().errors[0]).toMatchObject({ field: "body.priceCents" });
      expect(res.json().errors[0].message).toMatch(/R\$\s5,00 e R\$\s1\.000,00/);
    }
    expect((await createPlan(creator, { priceCents: 19.9 })).statusCode).toBe(400);
    expect((await createPlan(creator, { name: "  " })).statusCode).toBe(400);
    expect((await createPlan(creator, { benefits: ["ok", " "] })).statusCode).toBe(400);
    expect(
      (await createPlan(creator, { benefits: Array.from({ length: 11 }, (_, i) => `b${i}`) }))
        .statusCode,
    ).toBe(400);
  });

  it("só criador cria plano; plano de outro criador responde 404", async () => {
    const user = await verifiedSession();
    expect((await createPlan(user)).statusCode).toBe(403);
    const owner = await creatorSession();
    const other = await creatorSession();
    const { id } = (await createPlan(owner)).json();
    const res = await send({
      method: "PUT",
      url: `/v1/me/plans/${id}`,
      headers: authed(other.token, other.csrf),
      payload: plan({ name: "Tomado" }),
    });
    expect(res.statusCode).toBe(404);
    expect((await action(other, id, "deactivate")).statusCode).toBe(404);
  });

  it("mudar o preço cria um novo preço e preserva o antigo", async () => {
    const creator = await creatorSession();
    const { id, price } = (await createPlan(creator)).json();
    const res = await send({
      method: "PUT",
      url: `/v1/me/plans/${id}`,
      headers: authed(creator.token, creator.csrf),
      payload: plan({ name: "Apoiador+", priceCents: 2490 }),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ name: "Apoiador+", price: { amountCents: 2490 } });
    expect(res.json().price.id).not.toBe(price.id);
    const prices = await prisma.planPrice.findMany({ where: { planId: id } });
    expect(prices.map((p) => p.amountCents).sort()).toEqual([1990, 2490]);

    // Mesmo preço: nenhum registro novo.
    await send({
      method: "PUT",
      url: `/v1/me/plans/${id}`,
      headers: authed(creator.token, creator.csrf),
      payload: plan({ priceCents: 2490 }),
    });
    expect(await prisma.planPrice.count({ where: { planId: id } })).toBe(2);
  });

  it("limite de 5 planos ativos (D11), também ao reativar e sob concorrência", async () => {
    const creator = await creatorSession();
    const results = await Promise.all(
      Array.from({ length: 7 }, (_, index) => createPlan(creator, { name: `Plano ${index}` })),
    );
    expect(results.filter((res) => res.statusCode === 201)).toHaveLength(5);
    expect(results.filter((res) => res.statusCode === 409)).toHaveLength(2);

    const first = results.find((res) => res.statusCode === 201)?.json();
    expect((await action(creator, first.id, "deactivate")).json().status).toBe("INACTIVE");
    expect((await createPlan(creator, { name: "Sexto" })).statusCode).toBe(201);
    const reactivate = await action(creator, first.id, "activate");
    expect(reactivate.statusCode).toBe(409);
    expect(reactivate.json().detail).toMatch(/5 planos ativos/);
  });

  it("criador suspenso não mexe em planos", async () => {
    const creator = await creatorSession();
    await prisma.creatorProfile.update({
      where: { id: creator.creatorId },
      data: { status: "SUSPENDED" },
    });
    const res = await createPlan(creator);
    expect(res.statusCode).toBe(403);
  });
});

describe("planos no perfil público", () => {
  it("só aparecem planos ativos de criador verificado, sem dados internos", async () => {
    const creator = await creatorSession();
    const { id } = (await createPlan(creator, { name: "Visível" })).json();
    const hidden = (await createPlan(creator, { name: "Desativado" })).json();
    await action(creator, hidden.id, "deactivate");

    // Sem verificação de identidade: ainda não vende.
    const before = await send({ method: "GET", url: `/v1/creators/${creator.handle}/plans` });
    expect(before.statusCode).toBe(200);
    expect(before.json().plans).toEqual([]);

    await sellable(creator);
    const res = await send({ method: "GET", url: `/v1/creators/${creator.handle}/plans` });
    expect(res.headers["cache-control"]).toBe("public, max-age=60");
    expect(res.json().plans).toEqual([
      {
        id,
        name: "Visível",
        description: "Acesso aos bastidores.",
        benefits: ["Posts exclusivos", "Bastidores semanais"],
        priceCents: 1990,
        interval: "MONTHLY",
      },
    ]);
  });

  it("perfil inexistente responde 404", async () => {
    const res = await send({ method: "GET", url: "/v1/creators/nao_existe_xyz/plans" });
    expect(res.statusCode).toBe(404);
  });
});

describe("idempotência na criação de plano (§10.8)", () => {
  it("repetir com a mesma chave devolve o mesmo plano, sem criar outro", async () => {
    const creator = await creatorSession();
    const key = randomUUID();
    const first = await createPlan(creator, {}, key);
    expect(first.statusCode).toBe(201);
    const again = await createPlan(creator, {}, key);
    expect(again.statusCode).toBe(201);
    expect(again.headers["idempotent-replayed"]).toBe("true");
    expect(again.json().id).toBe(first.json().id);
    expect(await prisma.plan.count({ where: { creatorId: creator.creatorId } })).toBe(1);
  });

  it("mesma chave com outro conteúdo é recusada; sem chave também", async () => {
    const creator = await creatorSession();
    const key = randomUUID();
    expect((await createPlan(creator, {}, key)).statusCode).toBe(201);
    expect((await createPlan(creator, { name: "Outro" }, key)).statusCode).toBe(409);
    const missing = await createPlan(creator, {}, null);
    expect(missing.statusCode).toBe(400);
    expect((await createPlan(creator, {}, "curta")).statusCode).toBe(400);
  });

  it("depois de um erro, a mesma chave serve para a nova tentativa", async () => {
    const creator = await creatorSession();
    const key = randomUUID();
    expect((await createPlan(creator, { priceCents: 100 }, key)).statusCode).toBe(400);
    expect((await createPlan(creator, { priceCents: 100 }, key)).statusCode).toBe(400);
    expect((await createPlan(creator, { name: "Corrigido" }, key)).statusCode).toBe(201);
  });

  it("duas requisições simultâneas com a mesma chave criam um plano só", async () => {
    const creator = await creatorSession();
    const key = randomUUID();
    const results = await Promise.all([createPlan(creator, {}, key), createPlan(creator, {}, key)]);
    const codes = results.map((res) => res.statusCode).sort();
    expect(codes.filter((code) => code === 201).length).toBeGreaterThanOrEqual(1);
    expect(codes.every((code) => code === 201 || code === 409)).toBe(true);
    expect(await prisma.plan.count({ where: { creatorId: creator.creatorId } })).toBe(1);
  });

  it("a chave é de cada usuário: a mesma chave de outra pessoa não devolve o plano dela", async () => {
    const one = await creatorSession();
    const other = await creatorSession();
    const key = randomUUID();
    const mine = await createPlan(one, {}, key);
    const theirs = await createPlan(other, {}, key);
    expect(theirs.statusCode).toBe(201);
    expect(theirs.json().id).not.toBe(mine.json().id);
  });
});
