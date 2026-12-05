import { describe, expect, it } from "vitest";
import { uniqueEmail } from "@pc/db/testing";
import {
  authDeps,
  authed,
  emailsTo,
  loginAs,
  PASSWORD,
  prisma,
  registerBody,
  registerUser,
  send,
  setupAuthHarness,
  tokenFrom,
  uniqueIp,
} from "../../../test/auth-harness.js";
import { login } from "../auth.service.js";

setupAuthHarness();

const WRONG = "Senha-errada-123";

async function wrongLogins(email: string, times: number) {
  for (let i = 0; i < times; i += 1) {
    expect((await loginAs(email, WRONG)).res.statusCode).toBe(401);
  }
}

describe("bloqueio progressivo do login por conta", () => {
  it("5 senhas erradas bloqueiam até a senha certa, com Retry-After; key é HMAC", async () => {
    const email = await registerUser();
    await wrongLogins(email, 5);
    const locked = await loginAs(email);
    expect(locked.res.statusCode).toBe(429);
    expect(locked.res.json().code).toBe("rate_limited");
    expect(Number(locked.res.headers["retry-after"])).toBeGreaterThan(50);
    expect(Number(locked.res.headers["retry-after"])).toBeLessThanOrEqual(60);

    const rows = await prisma.authThrottle.findMany({
      where: { scope: "login:account", failures: 5 },
    });
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.key).toMatch(/^[0-9a-f]{64}$/);
      expect(row.key).not.toContain(email);
    }
    const audit = await prisma.auditLog.findFirst({
      where: { action: "auth.throttle.locked" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit?.after).toMatchObject({ scope: "login:account", lockSeconds: 60 });
  });

  it("e-mail sem conta é bloqueado do mesmo jeito (não revela se existe)", async () => {
    const email = uniqueEmail("inexistente");
    await wrongLogins(email, 5);
    expect((await loginAs(email, WRONG)).res.statusCode).toBe(429);
  });

  it("após o bloqueio vencer, senha certa entra e zera o contador; nova série dobra o tempo", async () => {
    const email = await registerUser();
    await wrongLogins(email, 5);
    await prisma.authThrottle.updateMany({
      where: { scope: "login:account", lockedUntil: { gt: new Date() } },
      data: { lockedUntil: new Date(Date.now() - 1000) },
    });
    // Ainda sem zerar: uma falha a mais depois do limite dobra o bloqueio.
    expect((await loginAs(email, WRONG)).res.statusCode).toBe(401);
    const again = await loginAs(email);
    expect(again.res.statusCode).toBe(429);
    expect(Number(again.res.headers["retry-after"])).toBeGreaterThan(60);

    await prisma.authThrottle.updateMany({
      where: { scope: "login:account", lockedUntil: { gt: new Date() } },
      data: { lockedUntil: new Date(Date.now() - 1000) },
    });
    expect((await loginAs(email)).res.statusCode).toBe(200);
    // Contador zerado: 4 erros não bloqueiam.
    await wrongLogins(email, 4);
    expect((await loginAs(email)).res.statusCode).toBe(200);
  });

  it("senha atual errada em ações logadas conta no mesmo bloqueio", async () => {
    const email = await registerUser();
    const { token, csrf } = await loginAs(email);
    for (let i = 0; i < 5; i += 1) {
      const res = await send({
        method: "POST",
        url: "/v1/auth/password/change",
        headers: authed(token, csrf),
        payload: { currentPassword: WRONG, newPassword: "Girassol-noturno-77" },
      });
      expect(res.statusCode).toBe(400);
    }
    const blocked = await send({
      method: "POST",
      url: "/v1/auth/password/change",
      headers: authed(token, csrf),
      payload: { currentPassword: PASSWORD, newPassword: "Girassol-noturno-77" },
    });
    expect(blocked.statusCode).toBe(429);
    expect((await loginAs(email)).res.statusCode).toBe(429);
  });
});

describe("bloqueio do login por IP", () => {
  it("30 falhas do mesmo IP (em contas diferentes) bloqueiam o IP", async () => {
    const meta = { ipAddress: uniqueIp(), userAgent: null, requestId: null };
    for (let i = 0; i < 30; i += 1) {
      await expect(
        login(authDeps(), { email: uniqueEmail("stuffing"), password: WRONG }, meta, null),
      ).rejects.toMatchObject({ code: "invalid_credentials" });
    }
    const email = await registerUser();
    await expect(
      login(authDeps(), { email, password: PASSWORD }, meta, null),
    ).rejects.toMatchObject({
      code: "rate_limited",
    });
    // Outro IP continua entrando normalmente.
    expect((await loginAs(email)).res.statusCode).toBe(200);
  });
});

describe("bloqueio de links inválidos por IP", () => {
  it("10 links inválidos do mesmo IP: o 11º recebe 429 mesmo com link válido", async () => {
    const email = await registerUser();
    const token = tokenFrom((await emailsTo(email))[0]?.text ?? "");
    const ip = uniqueIp();
    for (let i = 0; i < 10; i += 1) {
      const res = await send({
        method: "POST",
        url: "/v1/auth/verify-email",
        remoteAddress: ip,
        payload: { token: `invalido-${i}-${"x".repeat(30)}` },
      });
      expect(res.statusCode).toBe(400);
    }
    const blocked = await send({
      method: "POST",
      url: "/v1/auth/verify-email",
      remoteAddress: ip,
      payload: { token },
    });
    expect(blocked.statusCode).toBe(429);
    const elsewhere = await send({
      method: "POST",
      url: "/v1/auth/verify-email",
      payload: { token },
    });
    expect(elsewhere.statusCode).toBe(200);
  });
});

describe("limite de e-mails por destinatário (sem revelar nada)", () => {
  it("esqueci a senha: 3 e-mails; depois a resposta é igual, mas nada é enviado", async () => {
    const email = await registerUser();
    const responses = [];
    for (let i = 0; i < 5; i += 1) {
      responses.push(
        await send({ method: "POST", url: "/v1/auth/password/forgot", payload: { email } }),
      );
    }
    expect(new Set(responses.map((r) => r.body)).size).toBe(1);
    expect(responses.every((r) => r.statusCode === 202)).toBe(true);
    const resets = (await emailsTo(email)).filter((m) => /Redefinição/.test(m.subject));
    expect(resets).toHaveLength(3);
  });

  it("cadastro repetido com e-mail de conta confirmada: no máximo 2 avisos", async () => {
    const email = await registerUser();
    const verify = tokenFrom((await emailsTo(email))[0]?.text ?? "");
    await send({ method: "POST", url: "/v1/auth/verify-email", payload: { token: verify } });
    for (let i = 0; i < 4; i += 1) {
      expect(
        (await send({ method: "POST", url: "/v1/auth/register", payload: registerBody(email) }))
          .statusCode,
      ).toBe(202);
    }
    const notices = (await emailsTo(email)).filter((m) => /Tentativa de cadastro/.test(m.subject));
    expect(notices).toHaveLength(2);
  });
});

describe("auditoria", () => {
  it("registros de auditoria nunca guardam e-mail, senha ou token", async () => {
    const email = await registerUser();
    const token = tokenFrom((await emailsTo(email))[0]?.text ?? "");
    await send({ method: "POST", url: "/v1/auth/verify-email", payload: { token } });
    await loginAs(email, WRONG);
    const { token: session, csrf } = await loginAs(email);
    await send({ method: "POST", url: "/v1/auth/password/forgot", payload: { email } });
    await send({ method: "POST", url: "/v1/auth/logout", headers: authed(session, csrf) });

    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const rows = await prisma.auditLog.findMany({
      where: { OR: [{ actorUserId: user.id }, { resourceId: user.id }] },
    });
    const actions = rows.map((row) => row.action);
    for (const expected of [
      "auth.register",
      "auth.email.verified",
      "auth.login.failed",
      "auth.login.succeeded",
      "auth.password.reset_requested",
      "auth.logout",
    ]) {
      expect(actions).toContain(expected);
    }
    const dump = JSON.stringify(rows);
    expect(dump).not.toContain(email);
    expect(dump).not.toContain(PASSWORD);
    expect(dump).not.toContain(WRONG);
    expect(dump).not.toContain(token);
    expect(dump).not.toContain(session);
  });
});
