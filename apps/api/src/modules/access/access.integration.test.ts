import { afterEach, describe, expect, it } from "vitest";
import {
  adminSession,
  authed,
  prisma,
  registerBody,
  send,
  setupAuthHarness,
  verifiedSession,
} from "../../test/auth-harness.js";
import { uniqueEmail } from "@pc/db/testing";
import { INVITE_ONLY_FLAG } from "./access.service.js";

setupAuthHarness();

type Session = { token: string; csrf: string };
const REASON = "Lançamento para o grupo convidado";

function call(session: Session, method: "GET" | "PUT" | "POST", url: string, payload?: object) {
  return send({
    method,
    url,
    headers: authed(session.token, session.csrf),
    ...(payload ? { payload } : {}),
  });
}

const register = (email: string) =>
  send({ method: "POST", url: "/v1/auth/register", payload: registerBody(email) });

// O banco de teste é compartilhado: a flag sempre volta a desligada.
afterEach(async () => {
  await prisma.featureFlag.updateMany({
    where: { key: INVITE_ONLY_FLAG },
    data: { enabled: false },
  });
});

describe("lançamento controlado: cadastro só para convidados", () => {
  it("só SUPER_ADMIN mexe no acesso", async () => {
    const moderator = await adminSession("ADMIN", ["MODERATOR"]);
    const denied = await call(moderator, "PUT", "/v1/admin/access/invite-only", {
      enabled: true,
      reason: REASON,
    });
    expect(denied.statusCode).toBe(403);
    const user = await verifiedSession();
    expect((await call(user, "GET", "/v1/admin/access")).statusCode).toBe(403);
  });

  it("ligado, só e-mail convidado cria conta; quem já tem conta não é revelado", async () => {
    const superAdmin = await adminSession("SUPER_ADMIN");
    const invited = uniqueEmail("convidado");
    const outsider = uniqueEmail("de-fora");
    const existing = await verifiedSession();

    const on = await call(superAdmin, "PUT", "/v1/admin/access/invite-only", {
      enabled: true,
      reason: REASON,
    });
    expect(on.statusCode).toBe(200);
    expect(on.json().inviteOnly).toBe(true);

    const added = await call(superAdmin, "POST", "/v1/admin/access/invites", {
      emails: [` ${invited.toUpperCase()} `, invited],
      note: "Primeira turma",
    });
    expect(added.json()).toEqual({ added: 1, unchanged: 0 });

    const refused = await register(outsider);
    expect(refused.statusCode).toBe(400);
    expect(refused.json().errors[0]).toMatchObject({ field: "body.email" });
    expect(await prisma.user.findUnique({ where: { email: outsider } })).toBeNull();
    // A mesma recusa para quem já tem conta e não está na lista.
    const sameAnswer = await register(existing.email);
    expect(sameAnswer.statusCode).toBe(400);
    expect(sameAnswer.json().errors).toEqual(refused.json().errors);

    expect((await register(invited)).statusCode).toBe(202);
    // Login de quem já tem conta continua igual.
    const login = await send({
      method: "POST",
      url: "/v1/auth/login",
      payload: { email: existing.email, password: registerBody(existing.email).password },
    });
    expect(login.statusCode).toBe(200);

    const list = await call(superAdmin, "GET", "/v1/admin/access");
    expect(list.headers["cache-control"]).toBe("private, no-store");
    const invite = list.json().invites.find((item: { email: string }) => item.email === invited);
    expect(invite).toMatchObject({ note: "Primeira turma", accountCreated: true, revokedAt: null });

    // Convite retirado volta a barrar; incluir de novo reativa.
    const second = uniqueEmail("retirado");
    await call(superAdmin, "POST", "/v1/admin/access/invites", { emails: [second] });
    const secondId = (await call(superAdmin, "GET", "/v1/admin/access"))
      .json()
      .invites.find((item: { email: string }) => item.email === second).id;
    expect(
      (await call(superAdmin, "POST", `/v1/admin/access/invites/${secondId}/revoke`)).statusCode,
    ).toBe(200);
    expect(
      (await call(superAdmin, "POST", `/v1/admin/access/invites/${secondId}/revoke`)).statusCode,
    ).toBe(409);
    expect((await register(second)).statusCode).toBe(400);
    const again = await call(superAdmin, "POST", "/v1/admin/access/invites", {
      emails: [second, invited],
    });
    expect(again.json()).toEqual({ added: 1, unchanged: 1 });

    // Desligado, o cadastro volta a ser aberto.
    await call(superAdmin, "PUT", "/v1/admin/access/invite-only", {
      enabled: false,
      reason: "Abertura para todo mundo",
    });
    expect((await register(outsider)).statusCode).toBe(202);

    const actor = await prisma.user.findUniqueOrThrow({ where: { email: superAdmin.email } });
    const actions = await prisma.auditLog.findMany({
      where: { actorUserId: actor.id, action: { startsWith: "access." } },
      orderBy: { createdAt: "asc" },
      select: { action: true, after: true },
    });
    expect(actions.map((row) => row.action)).toEqual([
      "access.invite_only.updated",
      "access.invites.added",
      "access.invites.added",
      "access.invite.revoked",
      "access.invites.added",
      "access.invite_only.updated",
    ]);
    // Auditoria guarda contagens e motivo, não os e-mails.
    expect(JSON.stringify(actions)).not.toContain(invited);
  });
});
