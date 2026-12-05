import { describe, expect, it } from "vitest";
import { uniqueEmail } from "@pc/db/testing";
import { addHours } from "../../shared/dates.js";
import { hashToken } from "../../shared/security/tokens.js";
import {
  authed,
  birthDateYearsAgo,
  config,
  COOKIE,
  emailsTo,
  loginAs,
  ORIGIN,
  PASSWORD,
  prisma,
  registerBody,
  registerUser,
  send,
  setupAuthHarness,
  tokenFrom,
  uniqueIp,
} from "../../test/auth-harness.js";
import { csrfTokenFor } from "./csrf.js";
import { createSession, resolveSession, ROTATION_GRACE_MS } from "./session.service.js";

setupAuthHarness();

describe("cadastro", () => {
  it("cria conta, registra consentimentos e envia confirmação", async () => {
    const email = await registerUser();
    const user = await prisma.user.findUniqueOrThrow({
      where: { email },
      include: { consentRecords: true },
    });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.consentRecords.map((c) => c.kind).sort()).toEqual([
      "AGE_DECLARATION_18",
      "PRIVACY_POLICY",
      "TERMS_OF_USE",
    ]);
    const mails = await emailsTo(email);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.text).toContain(`${ORIGIN}/verificar-email#token=`);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "auth.register", actorUserId: user.id },
    });
    expect(audit).not.toBeNull();
  });

  it("normaliza o e-mail (espaços e maiúsculas)", async () => {
    const email = uniqueEmail();
    await send({
      method: "POST",
      url: "/v1/auth/register",
      payload: registerBody(`  ${email.toUpperCase()} `),
    });
    expect(await prisma.user.findUnique({ where: { email } })).not.toBeNull();
  });

  it("recusa menor de 18 anos (um dia antes de completar)", async () => {
    const email = uniqueEmail();
    const res = await send({
      method: "POST",
      url: "/v1/auth/register",
      payload: registerBody(email, { birthDate: birthDateYearsAgo(18, 1) }),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0].field).toBe("body.birthDate");
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
  });

  it("aceita quem completa 18 anos hoje", async () => {
    const email = uniqueEmail();
    const res = await send({
      method: "POST",
      url: "/v1/auth/register",
      payload: registerBody(email, { birthDate: birthDateYearsAgo(18, -1) }),
    });
    expect(res.statusCode).toBe(202);
  });

  it("exige aceitar os termos e declarar maioridade", async () => {
    const res = await send({
      method: "POST",
      url: "/v1/auth/register",
      payload: registerBody(uniqueEmail(), { acceptTerms: false, declareAdult: false }),
    });
    expect(res.statusCode).toBe(400);
    const fields = res
      .json()
      .errors.map((e: { field: string }) => e.field)
      .sort();
    expect(fields).toEqual(["body.acceptTerms", "body.declareAdult"]);
  });

  it("recusa senha comum", async () => {
    const res = await send({
      method: "POST",
      url: "/v1/auth/register",
      payload: registerBody(uniqueEmail(), { password: "flamengo2024!" }),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0]).toMatchObject({ field: "body.password" });
  });

  it("e-mail já cadastrado: mesma resposta, sem nova conta, aviso por e-mail", async () => {
    const email = await registerUser();
    const verifyToken = tokenFrom((await emailsTo(email))[0]?.text ?? "");
    await send({
      method: "POST",
      url: "/v1/auth/verify-email",
      payload: { token: verifyToken },
    });

    const first = await send({
      method: "POST",
      url: "/v1/auth/register",
      payload: registerBody(uniqueEmail()),
    });
    const again = await send({
      method: "POST",
      url: "/v1/auth/register",
      payload: registerBody(email),
    });
    expect(again.statusCode).toBe(first.statusCode);
    expect(again.json()).toEqual(first.json());
    expect(await prisma.user.count({ where: { email } })).toBe(1);
    const mails = await emailsTo(email);
    expect(mails.at(-1)?.subject).toMatch(/Tentativa de cadastro/);
    expect(mails.at(-1)?.text).toContain("/esqueci-a-senha");
  });
});

describe("confirmação de e-mail", () => {
  it("confirma com token válido e não aceita reutilização", async () => {
    const email = await registerUser();
    const token = tokenFrom((await emailsTo(email))[0]?.text ?? "");
    const ok = await send({
      method: "POST",
      url: "/v1/auth/verify-email",
      payload: { token },
    });
    expect(ok.statusCode).toBe(200);
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { email } })).emailVerifiedAt,
    ).not.toBeNull();

    const reused = await send({
      method: "POST",
      url: "/v1/auth/verify-email",
      payload: { token },
    });
    expect(reused.statusCode).toBe(400);
    expect(reused.json().code).toBe("invalid_token");
  });

  it("recusa token expirado", async () => {
    const email = await registerUser();
    const token = tokenFrom((await emailsTo(email))[0]?.text ?? "");
    await prisma.emailVerificationToken.update({
      where: { tokenHash: hashToken(token) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const res = await send({
      method: "POST",
      url: "/v1/auth/verify-email",
      payload: { token },
    });
    expect(res.json().code).toBe("invalid_token");
  });

  it("recusa token inventado", async () => {
    const res = await send({
      method: "POST",
      url: "/v1/auth/verify-email",
      payload: { token: "x".repeat(43) },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("invalid_token");
  });

  it("reenvio invalida o link anterior; e-mail desconhecido tem a mesma resposta", async () => {
    const email = await registerUser();
    const oldToken = tokenFrom((await emailsTo(email))[0]?.text ?? "");
    const resent = await send({
      method: "POST",
      url: "/v1/auth/resend-verification",
      payload: { email },
    });
    const unknown = await send({
      method: "POST",
      url: "/v1/auth/resend-verification",
      payload: { email: uniqueEmail() },
    });
    expect(resent.statusCode).toBe(202);
    expect(unknown.json()).toEqual(resent.json());

    const old = await send({
      method: "POST",
      url: "/v1/auth/verify-email",
      payload: { token: oldToken },
    });
    expect(old.json().code).toBe("invalid_token");
    const newToken = tokenFrom((await emailsTo(email)).at(-1)?.text ?? "");
    const ok = await send({
      method: "POST",
      url: "/v1/auth/verify-email",
      payload: { token: newToken },
    });
    expect(ok.statusCode).toBe(200);
  });
});

describe("login e sessão", () => {
  it("entra, define cookie seguro e devolve usuário + token CSRF", async () => {
    const email = await registerUser();
    const { res, token } = await loginAs(email);
    expect(res.statusCode).toBe(200);
    const cookie = res.cookies.find((c) => c.name === COOKIE);
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
    expect(token.length).toBeGreaterThan(30);
    const body = res.json();
    expect(body.user).toMatchObject({ email, emailVerified: false, role: "USER" });
    expect(body.user).not.toHaveProperty("passwordHash");

    const stored = await prisma.session.findFirstOrThrow({ where: { user: { email } } });
    expect(stored.tokenHash).toBe(hashToken(token));
    expect(stored.tokenHash).not.toBe(token);

    const session = await send({
      method: "GET",
      url: "/v1/auth/session",
      headers: authed(token),
    });
    expect(session.statusCode).toBe(200);
    expect(session.json().csrfToken).toBe(body.csrfToken);
  });

  it("senha errada e e-mail inexistente dão a mesma resposta", async () => {
    const email = await registerUser();
    const wrong = await loginAs(email, "Senha-errada-99");
    const unknown = await loginAs(uniqueEmail(), PASSWORD);
    expect(wrong.res.statusCode).toBe(401);
    expect(unknown.res.statusCode).toBe(401);
    expect(wrong.res.json().code).toBe("invalid_credentials");
    expect(unknown.res.json().title).toBe(wrong.res.json().title);
    expect(wrong.token).toBe("");
  });

  it("conta suspensa não entra", async () => {
    const email = await registerUser();
    await prisma.user.update({ where: { email }, data: { status: "SUSPENDED" } });
    const { res } = await loginAs(email);
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("account_unavailable");
  });

  it("sem cookie: 401; cookie inventado: 401 e cookie limpo", async () => {
    expect((await send({ method: "GET", url: "/v1/auth/session" })).statusCode).toBe(401);
    const res = await send({
      method: "GET",
      url: "/v1/auth/session",
      headers: authed("inventado-123"),
    });
    expect(res.statusCode).toBe(401);
    expect(res.cookies.find((c) => c.name === COOKIE)?.value).toBe("");
  });

  it("logout revoga a sessão no servidor", async () => {
    const email = await registerUser();
    const { token, csrf } = await loginAs(email);
    const out = await send({
      method: "POST",
      url: "/v1/auth/logout",
      headers: authed(token, csrf),
    });
    expect(out.statusCode).toBe(204);
    const after = await send({
      method: "GET",
      url: "/v1/auth/session",
      headers: authed(token),
    });
    expect(after.statusCode).toBe(401);
    const stored = await prisma.session.findFirstOrThrow({
      where: { tokenHash: hashToken(token) },
    });
    expect(stored.revokedReason).toBe("logout");
  });

  it("novo login no mesmo navegador encerra a sessão anterior", async () => {
    const email = await registerUser();
    const first = await loginAs(email);
    const res = await send({
      method: "POST",
      url: "/v1/auth/login",
      headers: authed(first.token),
      payload: { email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    const old = await send({
      method: "GET",
      url: "/v1/auth/session",
      headers: authed(first.token),
    });
    expect(old.statusCode).toBe(401);
  });
});

describe("rate limit por rota", () => {
  it("cadastro: 429 após 10 tentativas do mesmo IP em 1 hora", async () => {
    const rateLimitIp = uniqueIp();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const res = await send({
        method: "POST",
        url: "/v1/auth/register",
        remoteAddress: rateLimitIp,
        payload: registerBody(uniqueEmail()),
      });
      statuses.push(res.statusCode);
    }
    expect(statuses.slice(0, 10).every((status) => status === 202)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe("CSRF e origem", () => {
  it("requisição autenticada que altera estado sem token CSRF: 403", async () => {
    const { token } = await loginAs(await registerUser());
    const res = await send({
      method: "POST",
      url: "/v1/auth/logout",
      headers: authed(token),
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("csrf_failed");
  });

  it("token CSRF de outra sessão: 403", async () => {
    const a = await loginAs(await registerUser());
    const b = await loginAs(await registerUser());
    const res = await send({
      method: "POST",
      url: "/v1/auth/logout",
      headers: authed(a.token, b.csrf),
    });
    expect(res.statusCode).toBe(403);
  });

  it("origem desconhecida ou cross-site: 403, mesmo sem sessão", async () => {
    const evil = await send({
      method: "POST",
      url: "/v1/auth/login",
      headers: { origin: "https://site-malicioso.example" },
      payload: { email: uniqueEmail(), password: PASSWORD },
    });
    expect(evil.statusCode).toBe(403);
    expect(evil.json().code).toBe("csrf_failed");
    const crossSite = await send({
      method: "POST",
      url: "/v1/auth/register",
      headers: { "sec-fetch-site": "cross-site" },
      payload: registerBody(uniqueEmail()),
    });
    expect(crossSite.statusCode).toBe(403);
  });

  it("o token CSRF é o HMAC da sessão (nada guardado)", async () => {
    const { res, csrf } = await loginAs(await registerUser());
    const sessionId = (await prisma.session.findFirstOrThrow({ orderBy: { createdAt: "desc" } }))
      .id;
    expect(res.statusCode).toBe(200);
    expect(csrf).toBe(csrfTokenFor(sessionId, config.CSRF_SECRET));
  });
});

describe("gestão de sessões", () => {
  it("lista as sessões ativas com dispositivo e marca a atual", async () => {
    const email = await registerUser();
    const a = await loginAs(email);
    await loginAs(email);
    const res = await send({
      method: "GET",
      url: "/v1/auth/sessions",
      headers: authed(a.token),
    });
    expect(res.statusCode).toBe(200);
    const sessions = res.json().sessions;
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    expect(sessions[0].device).toBe("Chrome no Windows");
  });

  it("não deixa encerrar sessão de OUTRO usuário (404, sessão intacta)", async () => {
    const victim = await loginAs(await registerUser());
    const attacker = await loginAs(await registerUser());
    const victimSession = await prisma.session.findFirstOrThrow({
      where: { tokenHash: hashToken(victim.token) },
    });
    const res = await send({
      method: "DELETE",
      url: `/v1/auth/sessions/${victimSession.id}`,
      headers: authed(attacker.token, attacker.csrf),
    });
    expect(res.statusCode).toBe(404);
    const still = await send({
      method: "GET",
      url: "/v1/auth/session",
      headers: authed(victim.token),
    });
    expect(still.statusCode).toBe(200);
  });

  it("encerra uma sessão própria e as demais", async () => {
    const email = await registerUser();
    const a = await loginAs(email);
    const b = await loginAs(email);
    const c = await loginAs(email);
    const bSession = await prisma.session.findFirstOrThrow({
      where: { tokenHash: hashToken(b.token) },
    });
    const del = await send({
      method: "DELETE",
      url: `/v1/auth/sessions/${bSession.id}`,
      headers: authed(a.token, a.csrf),
    });
    expect(del.statusCode).toBe(204);
    expect(
      (await send({ method: "GET", url: "/v1/auth/session", headers: authed(b.token) })).statusCode,
    ).toBe(401);

    const others = await send({
      method: "POST",
      url: "/v1/auth/sessions/revoke-others",
      headers: authed(a.token, a.csrf),
    });
    expect(others.statusCode).toBe(200);
    expect(
      (await send({ method: "GET", url: "/v1/auth/session", headers: authed(c.token) })).statusCode,
    ).toBe(401);
    expect(
      (await send({ method: "GET", url: "/v1/auth/session", headers: authed(a.token) })).statusCode,
    ).toBe(200);
  });
});

describe("expiração e rotação de sessão", () => {
  const settings = {
    SESSION_ABSOLUTE_TTL_HOURS: 720,
    SESSION_IDLE_TTL_HOURS: 168,
    SESSION_ROTATION_HOURS: 24,
  };
  const meta = { ipAddress: null, userAgent: null, requestId: null };

  async function newUserId(): Promise<string> {
    const email = await registerUser();
    return (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
  }

  it("expira pelo prazo absoluto", async () => {
    const userId = await newUserId();
    const t0 = new Date();
    const { token } = await createSession(
      prisma,
      userId,
      { ...settings, SESSION_ABSOLUTE_TTL_HOURS: 2, SESSION_IDLE_TTL_HOURS: 2 },
      meta,
      t0,
    );
    const short = { ...settings, SESSION_ABSOLUTE_TTL_HOURS: 2, SESSION_IDLE_TTL_HOURS: 2 };
    expect(await resolveSession(prisma, token, short, addHours(t0, 1))).not.toBeNull();
    expect(await resolveSession(prisma, token, short, addHours(t0, 2.01))).toBeNull();
  });

  it("expira por inatividade", async () => {
    const userId = await newUserId();
    const t0 = new Date();
    const { token } = await createSession(prisma, userId, settings, meta, t0);
    expect(await resolveSession(prisma, token, settings, addHours(t0, 169))).toBeNull();
  });

  it("rotaciona o token após o intervalo; o antigo vale só no período de tolerância", async () => {
    const userId = await newUserId();
    const t0 = new Date();
    const { token } = await createSession(prisma, userId, settings, meta, t0);
    const t1 = addHours(t0, 25);
    const rotated = await resolveSession(prisma, token, settings, t1);
    expect(rotated?.rotatedToken).toBeTruthy();
    const newToken = rotated?.rotatedToken ?? "";

    // Requisição simultânea com o token antigo: aceita, sem nova rotação.
    const concurrent = await resolveSession(prisma, token, settings, new Date(t1.getTime() + 1000));
    expect(concurrent).not.toBeNull();
    expect(concurrent?.rotatedToken).toBeNull();

    const late = new Date(t1.getTime() + ROTATION_GRACE_MS + 1000);
    expect(await resolveSession(prisma, token, settings, late)).toBeNull();
    expect(await resolveSession(prisma, newToken, settings, late)).not.toBeNull();
  });

  it("a API troca o cookie quando rotaciona", async () => {
    const userId = await newUserId();
    const past = addHours(new Date(), -25);
    const { token } = await createSession(prisma, userId, settings, meta, past);
    const res = await send({
      method: "GET",
      url: "/v1/auth/session",
      headers: authed(token),
    });
    expect(res.statusCode).toBe(200);
    const cookie = res.cookies.find((c) => c.name === COOKIE);
    expect(cookie?.value).toBeTruthy();
    expect(cookie?.value).not.toBe(token);
  });

  it("usuário banido perde a sessão imediatamente", async () => {
    const userId = await newUserId();
    const { token } = await createSession(prisma, userId, settings, meta);
    await prisma.user.update({ where: { id: userId }, data: { status: "BANNED" } });
    expect(await resolveSession(prisma, token, settings)).toBeNull();
  });
});
