import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { InjectOptions } from "fastify";
import type { PgBoss } from "pg-boss";
import { createPrismaClient, type PrismaClient } from "@pc/db";
import { prepareTestDatabase, seedBase, uniqueEmail } from "@pc/db/testing";
import { buildApp, type App } from "../../app.js";
import { createQueue, ensureQueues, QUEUE } from "../../jobs/queue.js";
import { DecryptionError } from "../../shared/security/encryption.js";
import { createEncryptor } from "../../shared/security/index.js";
import { hashToken } from "../../shared/security/tokens.js";
import { addHours } from "../../shared/dates.js";
import { testConfig } from "../../test/config.js";
import { csrfTokenFor } from "./csrf.js";
import { createSession, resolveSession, ROTATION_GRACE_MS } from "./session.service.js";

const ORIGIN = "http://localhost:3000";
const COOKIE = "pc_session";
const PASSWORD = "Ventania-azul-42";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36";

let prisma: PrismaClient;
let boss: PgBoss;
let app: App;
const config = testConfig();
const encryptor = createEncryptor(config);
const startedAt = new Date();

beforeAll(async () => {
  const url = prepareTestDatabase();
  prisma = createPrismaClient(url);
  await seedBase(prisma);
  boss = createQueue({
    connectionString: url,
    role: "api",
    onError: (error) => {
      throw error;
    },
  });
  await boss.start();
  await ensureQueues(boss);
  app = await buildApp(testConfig({ DATABASE_URL: url }), {
    logger: false,
    readinessChecks: {},
    deps: { prisma, boss, encryptor },
  });
});

afterAll(async () => {
  // Remove só os jobs de e-mail criados por este arquivo (banco de teste): nenhum worker os
  // processa aqui, e deixá-los atrasaria o teste do worker em jobs.integration.test.ts.
  if (prisma && boss) {
    const ids = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id::text FROM pgboss.job WHERE name = ${QUEUE.emailSend} AND created_on >= ${startedAt}`;
    if (ids.length > 0)
      await boss.deleteJob(
        QUEUE.emailSend,
        ids.map((row) => row.id),
      );
  }
  await app?.close();
  await boss?.stop({ graceful: false });
  await prisma?.$disconnect();
});

let ipCounter = 0;

/** Cada requisição de teste vem de um IP diferente, para não esbarrar no rate limit por rota. */
function send(options: InjectOptions) {
  ipCounter += 1;
  return app.inject({
    remoteAddress: `10.0.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`,
    ...options,
  });
}

/** E-mails enfileirados (cifrados) para um destinatário nesta execução. */
async function emailsTo(to: string): Promise<{ subject: string; text: string }[]> {
  const rows = await prisma.$queryRaw<{ data: { encrypted: string } }[]>`
    SELECT data FROM pgboss.job
    WHERE name = 'email-send' AND created_on >= ${startedAt}
    ORDER BY created_on`;
  const found: { to: string; subject: string; text: string }[] = [];
  for (const row of rows) {
    try {
      found.push(JSON.parse(encryptor.decrypt(row.data.encrypted, "job:email-send")));
    } catch (error) {
      // Jobs de outros arquivos de teste usam outra chave (gerada por execução).
      if (!(error instanceof DecryptionError)) throw error;
    }
  }
  return found.filter((message) => message.to === to);
}

function tokenFrom(text: string): string {
  const match = /token=([A-Za-z0-9_-]+)/.exec(text);
  if (!match?.[1]) throw new Error("token não encontrado no e-mail");
  return match[1];
}

function birthDateYearsAgo(years: number, extraDays = 0): string {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - years);
  date.setUTCDate(date.getUTCDate() + extraDays);
  return date.toISOString().slice(0, 10);
}

function registerBody(email: string, overrides: Record<string, unknown> = {}) {
  return {
    displayName: "Pessoa Exemplo",
    email,
    password: PASSWORD,
    birthDate: "1990-05-10",
    acceptTerms: true,
    declareAdult: true,
    ...overrides,
  };
}

async function registerUser(email = uniqueEmail()) {
  const res = await send({
    method: "POST",
    url: "/v1/auth/register",
    headers: { origin: ORIGIN },
    payload: registerBody(email),
  });
  expect(res.statusCode).toBe(202);
  return email;
}

async function loginAs(email: string, password = PASSWORD) {
  const res = await send({
    method: "POST",
    url: "/v1/auth/login",
    headers: { origin: ORIGIN, "user-agent": UA },
    payload: { email, password },
  });
  const cookie = res.cookies.find((c) => c.name === COOKIE);
  return {
    res,
    token: cookie?.value ?? "",
    csrf: res.statusCode === 200 ? res.json().csrfToken : "",
  };
}

function authed(token: string, csrf?: string) {
  return {
    origin: ORIGIN,
    cookie: `${COOKIE}=${token}`,
    ...(csrf ? { "x-csrf-token": csrf } : {}),
  };
}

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
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      const res = await send({
        method: "POST",
        url: "/v1/auth/register",
        remoteAddress: "192.0.2.10",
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
