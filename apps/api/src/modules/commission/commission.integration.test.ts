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
import { resolveCommission } from "./commission.service.js";

setupAuthHarness();

type Session = { token: string; csrf: string };

function put(session: Session, url: string, payload: Record<string, unknown>) {
  return send({ method: "PUT", url, headers: authed(session.token, session.csrf), payload });
}

function get(session: Session, url: string) {
  return send({ method: "GET", url, headers: authed(session.token, session.csrf) });
}

describe("comissão por criador (D30)", () => {
  it("SUPER_ADMIN define exceção, com histórico e auditoria; remover volta à global", async () => {
    const superAdmin = await adminSession("SUPER_ADMIN");
    const creator = await creatorSession();
    const url = `/v1/admin/commission/creators/${creator.handle}`;

    const before = await get(superAdmin, url);
    expect(before.statusCode).toBe(200);
    expect(before.headers["cache-control"]).toBe("private, no-store");
    expect(before.json()).toMatchObject({ effective: { source: "GLOBAL" }, history: [] });

    const set = await put(superAdmin, url, { basisPoints: 1000, reason: "Parceria de lançamento" });
    expect(set.statusCode).toBe(200);
    expect(set.json()).toMatchObject({
      creator: { handle: creator.handle },
      effective: { basisPoints: 1000, source: "CREATOR" },
      history: [{ basisPoints: 1000, reason: "Parceria de lançamento", scope: "CREATOR" }],
    });
    expect((await resolveCommission(prisma, creator.creatorId)).basisPoints).toBe(1000);

    // Mesmo valor de novo: nada a mudar.
    const same = await put(superAdmin, url, { basisPoints: 1000, reason: "de novo" });
    expect(same.statusCode).toBe(409);

    const cleared = await put(superAdmin, url, { basisPoints: null, reason: "Fim da parceria" });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json().effective.source).toBe("GLOBAL");
    expect(cleared.json().history).toHaveLength(2);
    expect(
      (await put(superAdmin, url, { basisPoints: null, reason: "outra vez" })).statusCode,
    ).toBe(409);

    const audits = await prisma.auditLog.findMany({
      where: { resourceType: "CreatorProfile", resourceId: creator.creatorId },
      orderBy: { createdAt: "asc" },
    });
    expect(audits.map((audit) => audit.action)).toEqual([
      "commission.creator.updated",
      "commission.creator.cleared",
    ]);
    expect(audits[0]?.before).toMatchObject({ basisPoints: null });
    expect(audits[0]?.after).toMatchObject({ basisPoints: 1000 });
  });

  it("valida percentual e motivo, e responde 404 para @handle inexistente", async () => {
    const superAdmin = await adminSession("SUPER_ADMIN");
    const creator = await creatorSession();
    const url = `/v1/admin/commission/creators/${creator.handle}`;
    for (const payload of [
      { basisPoints: 10_001, reason: "acima de 100%" },
      { basisPoints: -1, reason: "negativo" },
      { basisPoints: 12.5, reason: "fracionado" },
      { basisPoints: 1000, reason: "  " },
    ]) {
      expect((await put(superAdmin, url, payload)).statusCode).toBe(400);
    }
    const missing = await put(superAdmin, "/v1/admin/commission/creators/nao_existe_xyz", {
      basisPoints: 1000,
      reason: "teste",
    });
    expect(missing.statusCode).toBe(404);
  });
});

describe("permissões", () => {
  it("ADMIN só consulta; criador e usuário comum não veem nada", async () => {
    const admin = await adminSession("ADMIN");
    const creator = await creatorSession();
    const user = await verifiedSession();

    expect((await get(admin, "/v1/admin/commission")).statusCode).toBe(200);
    expect(
      (await put(admin, "/v1/admin/commission/global", { basisPoints: 1000, reason: "não" }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await put(admin, `/v1/admin/commission/creators/${creator.handle}`, {
          basisPoints: 0,
          reason: "não",
        })
      ).statusCode,
    ).toBe(403);
    for (const session of [creator, user]) {
      expect((await get(session, "/v1/admin/commission")).statusCode).toBe(403);
      expect(
        (await get(session, `/v1/admin/commission/creators/${creator.handle}`)).statusCode,
      ).toBe(403);
    }
    expect((await send({ method: "GET", url: "/v1/admin/commission" })).statusCode).toBe(401);
  });
});

describe("comissão global", () => {
  it("SUPER_ADMIN muda a global com motivo; vale para novos pagamentos e fica no histórico", async () => {
    const superAdmin = await adminSession("SUPER_ADMIN");
    const current = (await get(superAdmin, "/v1/admin/commission")).json();
    const original: number = current.global.basisPoints;
    const next = original === 1250 ? 1300 : 1250;

    const changed = await put(superAdmin, "/v1/admin/commission/global", {
      basisPoints: next,
      reason: "Teste automatizado",
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.json().globalHistory[0]).toMatchObject({
      scope: "GLOBAL",
      basisPoints: next,
      reason: "Teste automatizado",
      createdBy: expect.any(String),
    });
    const audit = await prisma.auditLog.findFirst({
      where: { action: "commission.global.updated" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit?.before).toMatchObject({ basisPoints: original });

    expect(
      (
        await put(superAdmin, "/v1/admin/commission/global", {
          basisPoints: next,
          reason: "igual",
        })
      ).statusCode,
    ).toBe(409);

    // Devolve o valor anterior para não afetar quem usa o banco de teste depois.
    const restored = await put(superAdmin, "/v1/admin/commission/global", {
      basisPoints: original,
      reason: "Restaura após teste",
    });
    expect(restored.statusCode).toBe(200);
  });

  it("lista criadores com comissão própria em vigor", async () => {
    const superAdmin = await adminSession("SUPER_ADMIN");
    const creator = await creatorSession();
    await put(superAdmin, `/v1/admin/commission/creators/${creator.handle}`, {
      basisPoints: 500,
      reason: "Exceção listada",
    });
    const overview = (await get(superAdmin, "/v1/admin/commission")).json();
    expect(overview.overrides).toContainEqual(
      expect.objectContaining({
        creator: expect.objectContaining({ handle: creator.handle }),
        basisPoints: 500,
      }),
    );
  });
});

describe("criador", () => {
  it("vê a comissão que vale para ele na tela de planos", async () => {
    const superAdmin = await adminSession("SUPER_ADMIN");
    const creator = await creatorSession();
    await put(superAdmin, `/v1/admin/commission/creators/${creator.handle}`, {
      basisPoints: 800,
      reason: "Exceção do criador",
    });
    const plans = await get(creator, "/v1/me/plans");
    expect(plans.json().commission).toEqual({ basisPoints: 800, source: "CREATOR" });
  });
});
