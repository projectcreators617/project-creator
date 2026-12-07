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

setupAuthHarness();

type Session = { token: string; csrf: string };
const REASON = "Entrou na equipe de atendimento";

function call(session: Session, method: "GET" | "PUT", url: string, payload?: object) {
  return send({
    method,
    url,
    headers: authed(session.token, session.csrf),
    ...(payload ? { payload } : {}),
  });
}

describe("papéis administrativos (§4.4, ADR 0028)", () => {
  it("SUPER_ADMIN dá e tira papéis, com auditoria; a conta passa a ter só as permissões do papel", async () => {
    const superAdmin = await adminSession("SUPER_ADMIN");
    const user = await verifiedSession();

    const grant = await call(superAdmin, "PUT", "/v1/admin/staff", {
      email: user.email,
      adminRoles: ["FINANCE", "SUPPORT"],
      reason: REASON,
    });
    expect(grant.statusCode).toBe(200);
    expect(grant.json()).toMatchObject({ role: "ADMIN", adminRoles: ["SUPPORT", "FINANCE"] });

    const me = await call(user, "GET", "/v1/auth/session");
    expect(me.json().user.adminPermissions).toEqual(["admin.read", "finance.act"]);

    const list = await call(superAdmin, "GET", "/v1/admin/staff");
    expect(list.headers["cache-control"]).toBe("private, no-store");
    expect(list.json().items.some((m: { email: string }) => m.email === user.email)).toBe(true);

    const again = await call(superAdmin, "PUT", "/v1/admin/staff", {
      email: user.email,
      adminRoles: ["SUPPORT", "FINANCE"],
      reason: REASON,
    });
    expect(again.statusCode).toBe(409);

    const revoke = await call(superAdmin, "PUT", "/v1/admin/staff", {
      email: user.email,
      adminRoles: [],
      reason: "Saiu da equipe de atendimento",
    });
    expect(revoke.json()).toMatchObject({ role: "USER", adminRoles: [] });

    const target = await prisma.user.findUniqueOrThrow({ where: { email: user.email } });
    const audits = await prisma.auditLog.findMany({
      where: { action: "admin.staff.updated", resourceId: target.id },
      orderBy: { createdAt: "asc" },
    });
    expect(audits.map((a) => a.after)).toEqual([
      { role: "ADMIN", adminRoles: ["SUPPORT", "FINANCE"], reason: REASON },
      { role: "USER", adminRoles: [], reason: "Saiu da equipe de atendimento" },
    ]);
  });

  it("recusa a si mesmo, super administrador, criador e quem não é SUPER_ADMIN", async () => {
    const superAdmin = await adminSession("SUPER_ADMIN");
    const otherSuper = await adminSession("SUPER_ADMIN");
    const creator = await creatorSession();
    const moderator = await adminSession("ADMIN", ["MODERATOR", "FINANCE"]);
    const body = (email: string) => ({ email, adminRoles: ["SUPPORT"], reason: REASON });

    expect(
      (await call(superAdmin, "PUT", "/v1/admin/staff", body(superAdmin.email))).statusCode,
    ).toBe(409);
    expect(
      (await call(superAdmin, "PUT", "/v1/admin/staff", body(otherSuper.email))).statusCode,
    ).toBe(409);
    expect((await call(superAdmin, "PUT", "/v1/admin/staff", body(creator.email))).statusCode).toBe(
      409,
    );
    expect(
      (await call(superAdmin, "PUT", "/v1/admin/staff", body("ninguem@exemplo.test"))).statusCode,
    ).toBe(404);
    expect((await call(moderator, "GET", "/v1/admin/staff")).statusCode).toBe(403);
    expect((await call(moderator, "PUT", "/v1/admin/staff", body(creator.email))).statusCode).toBe(
      403,
    );
  });

  it("cada papel só decide o que é dele", async () => {
    const support = await adminSession("ADMIN", ["SUPPORT"]);
    const finance = await adminSession("ADMIN", ["FINANCE"]);
    const moderator = await adminSession("ADMIN", ["MODERATOR"]);
    const id = "00000000-0000-7000-8000-000000000000";
    const note = { reason: "Motivo com mais de dez letras" };

    // Consultar: toda a administração.
    for (const s of [support, finance, moderator]) {
      expect((await call(s, "GET", "/v1/admin/payouts")).statusCode).toBe(200);
    }
    // Decidir candidatura: só moderação (404 = passou da permissão e não achou).
    const review = (s: Session) =>
      send({
        method: "POST",
        url: `/v1/admin/creator-applications/${id}/approve`,
        headers: authed(s.token, s.csrf),
        payload: {},
      });
    expect((await review(support)).statusCode).toBe(403);
    expect((await review(finance)).statusCode).toBe(403);
    expect((await review(moderator)).statusCode).not.toBe(403);
    // Decidir repasse: só financeiro.
    const reject = (s: Session) =>
      send({
        method: "POST",
        url: `/v1/admin/payouts/${id}/reject`,
        headers: authed(s.token, s.csrf),
        payload: note,
      });
    expect((await reject(support)).statusCode).toBe(403);
    expect((await reject(moderator)).statusCode).toBe(403);
    expect((await reject(finance)).statusCode).not.toBe(403);
    // Configurações: só SUPER_ADMIN.
    const commission = await call(finance, "PUT", "/v1/admin/commission/global", {
      basisPoints: 1200,
      reason: REASON,
    });
    expect(commission.statusCode).toBe(403);
  });
});
