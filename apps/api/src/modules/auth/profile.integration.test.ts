import { describe, expect, it } from "vitest";
import {
  authed,
  creatorSession,
  PASSWORD,
  prisma,
  send,
  setupAuthHarness,
  verifiedSession,
} from "../../test/auth-harness.js";

setupAuthHarness();

type Session = { token: string; csrf: string };

function update(session: Session, payload: Record<string, unknown>) {
  return send({
    method: "POST",
    url: "/v1/auth/profile",
    headers: authed(session.token, session.csrf),
    payload,
  });
}

describe("correção de dados pessoais (§14)", () => {
  it("corrige nome e data com a senha; menor de idade e senha errada são recusados", async () => {
    const session = await verifiedSession();
    const me = await send({
      method: "GET",
      url: "/v1/auth/session",
      headers: authed(session.token),
    });
    const userId = me.json().user.id as string;

    const wrong = await update(session, { currentPassword: "Errada-errada-1", displayName: "X" });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().errors[0].field).toBe("body.currentPassword");
    // Nada para corrigir.
    expect((await update(session, { currentPassword: PASSWORD })).statusCode).toBe(400);
    const underage = await update(session, { currentPassword: PASSWORD, birthDate: "2015-05-10" });
    expect(underage.statusCode).toBe(400);

    const ok = await update(session, {
      currentPassword: PASSWORD,
      displayName: "Nome Corrigido",
      birthDate: "1990-02-03",
    });
    expect(ok.statusCode).toBe(200);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.displayName).toBe("Nome Corrigido");
    expect(user.birthDate.toISOString().slice(0, 10)).toBe("1990-02-03");
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: "account.profile.updated", resourceId: userId },
    });
    // Só quais campos mudaram: nada do valor.
    expect(audit.after).toEqual({ fields: ["displayName", "birthDate"] });
  });

  it("criador com identidade verificada não troca a data sozinho, mas troca o nome", async () => {
    const creator = await creatorSession();
    await prisma.creatorProfile.update({
      where: { id: creator.creatorId },
      data: { kycApprovedAt: new Date() },
    });
    const date = await update(creator, { currentPassword: PASSWORD, birthDate: "1985-01-01" });
    expect(date.statusCode).toBe(400);
    expect(JSON.stringify(date.json())).toContain("fale com o suporte");
    expect(
      (await update(creator, { currentPassword: PASSWORD, displayName: "Novo Nome" })).statusCode,
    ).toBe(200);
  });
});

describe("limites das rotas logadas da conta", () => {
  it("contam por conta: outra pessoa no mesmo IP não é barrada", async () => {
    const first = await verifiedSession();
    const second = await verifiedSession();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      statuses.push((await update(first, { currentPassword: PASSWORD })).statusCode);
    }
    expect(statuses.at(-1)).toBe(429);
    expect((await update(second, { currentPassword: PASSWORD })).statusCode).toBe(400);
  });
});
