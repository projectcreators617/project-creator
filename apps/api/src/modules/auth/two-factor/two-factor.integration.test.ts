import { describe, expect, it } from "vitest";
import { requireAdmin } from "../auth.plugin.js";
import {
  authDeps,
  authed,
  emailsTo,
  loginAs,
  ORIGIN,
  PASSWORD,
  prisma,
  registerUser,
  send,
  setupAuthHarness,
} from "../../../test/auth-harness.js";
import { CHALLENGE_TTL_MS, loginWithSecondFactor } from "./two-factor.service.js";
import { totpAt } from "./totp.js";

// Rota só de teste, protegida como o futuro painel administrativo.
setupAuthHarness({
  registerV1: async (v1) => {
    v1.get("/test/admin-only", { preHandler: requireAdmin }, async () => ({ ok: true }));
  },
});

const meta = { ipAddress: null, userAgent: null, requestId: null };

async function userIdOf(email: string): Promise<string> {
  return (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
}

/**
 * Código válido "agora". Cada código só vale uma vez por passo de 30 s; nos testes que usam
 * vários códigos seguidos, libera o passo atual de novo (só no banco de teste).
 */
async function currentCode(email: string, secret: string): Promise<string> {
  await prisma.twoFactorSecret.update({
    where: { userId: await userIdOf(email) },
    data: { lastUsedTimeStep: null },
  });
  return totpAt(secret, new Date());
}

async function enableTwoFactor(email: string) {
  const { token, csrf } = await loginAs(email);
  const setup = await send({
    method: "POST",
    url: "/v1/auth/two-factor/setup",
    headers: authed(token, csrf),
    payload: { currentPassword: PASSWORD },
  });
  expect(setup.statusCode).toBe(200);
  const { secret, otpauthUri } = setup.json();
  const confirm = await send({
    method: "POST",
    url: "/v1/auth/two-factor/confirm",
    headers: authed(token, csrf),
    payload: { code: totpAt(secret, new Date()) },
  });
  expect(confirm.statusCode).toBe(200);
  return { secret, otpauthUri, codes: confirm.json().recoveryCodes as string[], token, csrf };
}

async function passwordStep(email: string) {
  const res = await send({
    method: "POST",
    url: "/v1/auth/login",
    headers: { origin: ORIGIN },
    payload: { email, password: PASSWORD },
  });
  return { res, challengeToken: res.json().challengeToken as string };
}

async function secondStep(challengeToken: string, code: string) {
  return send({
    method: "POST",
    url: "/v1/auth/login/two-factor",
    headers: { origin: ORIGIN },
    payload: { challengeToken, code },
  });
}

describe("ativar a verificação em duas etapas", () => {
  it("exige a senha atual para começar", async () => {
    const { token, csrf } = await loginAs(await registerUser());
    const res = await send({
      method: "POST",
      url: "/v1/auth/two-factor/setup",
      headers: authed(token, csrf),
      payload: { currentPassword: "Errada-errada-1" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().errors[0].field).toBe("body.currentPassword");
  });

  it("só ativa com código correto; segredo cifrado e códigos só como hash", async () => {
    const email = await registerUser();
    const { token, csrf } = await loginAs(email);
    const setup = await send({
      method: "POST",
      url: "/v1/auth/two-factor/setup",
      headers: authed(token, csrf),
      payload: { currentPassword: PASSWORD },
    });
    const { secret, otpauthUri } = setup.json();
    expect(otpauthUri).toMatch(/^otpauth:\/\/totp\/PROJECT%20CREATOR:/);
    expect(otpauthUri).toContain("issuer=PROJECT+CREATOR");

    const stored = await prisma.twoFactorSecret.findUniqueOrThrow({
      where: { userId: await userIdOf(email) },
    });
    expect(stored.secretEncrypted).not.toContain(secret);
    expect(stored.confirmedAt).toBeNull();

    const wrong = await send({
      method: "POST",
      url: "/v1/auth/two-factor/confirm",
      headers: authed(token, csrf),
      payload: { code: "000000" === totpAt(secret, new Date()) ? "111111" : "000000" },
    });
    expect(wrong.statusCode).toBe(400);

    const ok = await send({
      method: "POST",
      url: "/v1/auth/two-factor/confirm",
      headers: authed(token, csrf),
      payload: { code: totpAt(secret, new Date()) },
    });
    expect(ok.statusCode).toBe(200);
    const codes: string[] = ok.json().recoveryCodes;
    expect(codes).toHaveLength(10);
    const hashes = await prisma.recoveryCode.findMany({ where: { userId: await userIdOf(email) } });
    expect(hashes).toHaveLength(10);
    for (const row of hashes) expect(codes).not.toContain(row.codeHash);

    const session = await send({ method: "GET", url: "/v1/auth/session", headers: authed(token) });
    expect(session.json().user.twoFactorEnabled).toBe(true);
    expect((await emailsTo(email)).some((m) => /duas etapas ativada/.test(m.subject))).toBe(true);
  });
});

describe("login em duas etapas", () => {
  it("senha certa não cria sessão: pede o código", async () => {
    const email = await registerUser();
    await enableTwoFactor(email);
    const { res, challengeToken } = await passwordStep(email);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ twoFactorRequired: true, challengeToken });
    expect(res.cookies.find((c) => c.name === "pc_session")).toBeUndefined();
  });

  it("código errado: 401; código certo: sessão; mesmo código de novo: 401", async () => {
    const email = await registerUser();
    const { secret } = await enableTwoFactor(email);
    const { challengeToken } = await passwordStep(email);

    const wrong = await secondStep(
      challengeToken,
      "000000" === totpAt(secret, new Date()) ? "111111" : "000000",
    );
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().code).toBe("two_factor_invalid");

    const code = await currentCode(email, secret);
    const ok = await secondStep(challengeToken, code);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.twoFactorEnabled).toBe(true);
    const token = ok.cookies.find((c) => c.name === "pc_session")?.value ?? "";
    expect(
      (await send({ method: "GET", url: "/v1/auth/session", headers: authed(token) })).statusCode,
    ).toBe(200);

    const replay = await secondStep((await passwordStep(email)).challengeToken, code);
    expect(replay.statusCode).toBe(401);
  });

  it("código de recuperação vale uma vez e gera alerta com o que resta", async () => {
    const email = await registerUser();
    const { codes } = await enableTwoFactor(email);
    const first = await secondStep(
      (await passwordStep(email)).challengeToken,
      codes[0]?.toUpperCase() ?? "",
    );
    expect(first.statusCode).toBe(200);
    const again = await secondStep((await passwordStep(email)).challengeToken, codes[0] ?? "");
    expect(again.statusCode).toBe(401);
    const alert = (await emailsTo(email)).find((m) => /recuperação usado/.test(m.subject));
    expect(alert?.text).toContain("Restam 9");
  });

  it("desafio adulterado, vencido ou anterior a uma troca de senha: 401", async () => {
    const email = await registerUser();
    const { secret } = await enableTwoFactor(email);
    const { challengeToken } = await passwordStep(email);

    // Troca um caractere do meio: no fim do base64url há bits de preenchimento que o
    // decodificador ignora, e trocar só o final às vezes gerava os mesmos bytes.
    const middle = Math.floor(challengeToken.length / 2);
    const flipped = challengeToken[middle] === "A" ? "B" : "A";
    const tampered = await secondStep(
      `${challengeToken.slice(0, middle)}${flipped}${challengeToken.slice(middle + 1)}`,
      await currentCode(email, secret),
    );
    expect(tampered.json().code).toBe("unauthorized");

    const later = new Date(Date.now() + CHALLENGE_TTL_MS + 1000);
    await expect(
      loginWithSecondFactor(
        authDeps(),
        { challengeToken, code: totpAt(secret, later) },
        meta,
        null,
        later,
      ),
    ).rejects.toMatchObject({ code: "unauthorized" });

    await prisma.user.update({ where: { email }, data: { passwordChangedAt: new Date() } });
    const afterChange = await secondStep(challengeToken, await currentCode(email, secret));
    expect(afterChange.json().code).toBe("unauthorized");
  });
});

describe("desativar e gerar novos códigos", () => {
  it("desativar exige senha e código; depois o login volta a ser só com senha", async () => {
    const email = await registerUser();
    const { secret, token, csrf } = await enableTwoFactor(email);
    const wrong = await send({
      method: "POST",
      url: "/v1/auth/two-factor/disable",
      headers: authed(token, csrf),
      payload: { currentPassword: PASSWORD, code: "abcde-fghjk" },
    });
    expect(wrong.statusCode).toBe(400);
    const ok = await send({
      method: "POST",
      url: "/v1/auth/two-factor/disable",
      headers: authed(token, csrf),
      payload: { currentPassword: PASSWORD, code: await currentCode(email, secret) },
    });
    expect(ok.statusCode).toBe(200);
    expect(await prisma.recoveryCode.count({ where: { userId: await userIdOf(email) } })).toBe(0);
    expect((await loginAs(email)).res.json().csrfToken).toBeTruthy();
    expect((await emailsTo(email)).some((m) => /desativada/.test(m.subject))).toBe(true);
  });

  it("novos códigos invalidam os anteriores", async () => {
    const email = await registerUser();
    const { secret, codes, token, csrf } = await enableTwoFactor(email);
    const res = await send({
      method: "POST",
      url: "/v1/auth/two-factor/recovery-codes",
      headers: authed(token, csrf),
      payload: { currentPassword: PASSWORD, code: await currentCode(email, secret) },
    });
    expect(res.statusCode).toBe(200);
    const fresh: string[] = res.json().recoveryCodes;
    const old = await secondStep((await passwordStep(email)).challengeToken, codes[1] ?? "");
    expect(old.statusCode).toBe(401);
    const ok = await secondStep((await passwordStep(email)).challengeToken, fresh[0] ?? "");
    expect(ok.statusCode).toBe(200);
  });
});

describe("obrigatória para administradores", () => {
  it("admin sem 2FA entra, mas o painel exige configurar; depois libera", async () => {
    const email = await registerUser();
    await prisma.user.update({ where: { email }, data: { role: "ADMIN" } });
    const { res, token } = await loginAs(email);
    expect(res.json().user).toMatchObject({
      role: "ADMIN",
      twoFactorEnabled: false,
      twoFactorSetupRequired: true,
    });
    const blocked = await send({
      method: "GET",
      url: "/v1/test/admin-only",
      headers: authed(token),
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe("two_factor_required");

    // Ativada em outra sessão: a sessão antiga (aberta sem 2FA) é encerrada.
    const enabled = await enableTwoFactor(email);
    expect(
      (await send({ method: "GET", url: "/v1/auth/session", headers: authed(token) })).statusCode,
    ).toBe(401);
    // A sessão que confirmou o código passa a acessar o painel.
    const allowed = await send({
      method: "GET",
      url: "/v1/test/admin-only",
      headers: authed(enabled.token),
    });
    expect(allowed.statusCode).toBe(200);
  });

  it("admin com 2FA acessa o painel e não pode desativar", async () => {
    const email = await registerUser();
    await prisma.user.update({ where: { email }, data: { role: "SUPER_ADMIN" } });
    const { secret } = await enableTwoFactor(email);
    const login = await secondStep(
      (await passwordStep(email)).challengeToken,
      await currentCode(email, secret),
    );
    const token = login.cookies.find((c) => c.name === "pc_session")?.value ?? "";
    const csrf = login.json().csrfToken;
    expect(login.json().user.twoFactorSetupRequired).toBe(false);
    expect(
      (await send({ method: "GET", url: "/v1/test/admin-only", headers: authed(token) }))
        .statusCode,
    ).toBe(200);

    const disable = await send({
      method: "POST",
      url: "/v1/auth/two-factor/disable",
      headers: authed(token, csrf),
      payload: { currentPassword: PASSWORD, code: await currentCode(email, secret) },
    });
    expect(disable.statusCode).toBe(403);
    expect(disable.json().code).toBe("two_factor_mandatory");
  });

  it("usuário comum com 2FA não acessa o painel", async () => {
    const email = await registerUser();
    const { token } = await enableTwoFactor(email);
    const res = await send({ method: "GET", url: "/v1/test/admin-only", headers: authed(token) });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("forbidden");
  });
});
