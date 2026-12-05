import { describe, expect, it } from "vitest";
import { uniqueEmail } from "@pc/db/testing";
import { hashToken } from "../../shared/security/tokens.js";
import {
  authed,
  emailsTo,
  loginAs,
  ORIGIN,
  PASSWORD,
  prisma,
  registerUser,
  send,
  setupAuthHarness,
  tokenFrom,
} from "../../test/auth-harness.js";

setupAuthHarness();

const NEW_PASSWORD = "Girassol-noturno-77";

async function mailWithSubject(to: string, subject: RegExp) {
  return (await emailsTo(to)).filter((mail) => subject.test(mail.subject));
}

async function forgot(email: string) {
  return send({ method: "POST", url: "/v1/auth/password/forgot", payload: { email } });
}

async function resetTokenFor(email: string): Promise<string> {
  await forgot(email);
  return tokenFrom((await mailWithSubject(email, /Redefinição de senha/)).at(-1)?.text ?? "");
}

async function isLoggedIn(token: string): Promise<boolean> {
  return (
    (await send({ method: "GET", url: "/v1/auth/session", headers: authed(token) })).statusCode ===
    200
  );
}

describe("esqueci a senha", () => {
  it("mesma resposta para conta existente e inexistente; só a existente recebe link", async () => {
    const email = await registerUser();
    const unknownEmail = uniqueEmail();
    const known = await forgot(email);
    const unknown = await forgot(unknownEmail);
    expect(known.statusCode).toBe(202);
    expect(unknown.statusCode).toBe(202);
    expect(unknown.json()).toEqual(known.json());
    const mails = await mailWithSubject(email, /Redefinição de senha/);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.text).toContain(`${ORIGIN}/redefinir-senha#token=`);
    expect(await emailsTo(unknownEmail)).toHaveLength(0);
  });

  it("conta suspensa não recebe link", async () => {
    const email = await registerUser();
    await prisma.user.update({ where: { email }, data: { status: "SUSPENDED" } });
    await forgot(email);
    expect(await mailWithSubject(email, /Redefinição de senha/)).toHaveLength(0);
  });
});

describe("redefinir senha pelo link", () => {
  it("troca a senha, encerra TODAS as sessões e avisa por e-mail", async () => {
    const email = await registerUser();
    const a = await loginAs(email);
    const b = await loginAs(email);
    const token = await resetTokenFor(email);

    const res = await send({
      method: "POST",
      url: "/v1/auth/password/reset",
      payload: { token, password: NEW_PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    expect(await isLoggedIn(a.token)).toBe(false);
    expect(await isLoggedIn(b.token)).toBe(false);
    expect((await loginAs(email, PASSWORD)).res.statusCode).toBe(401);
    expect((await loginAs(email, NEW_PASSWORD)).res.statusCode).toBe(200);
    expect(await mailWithSubject(email, /Sua senha foi alterada/)).toHaveLength(1);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.passwordChangedAt).not.toBeNull();
    expect(user.emailVerifiedAt).not.toBeNull();
  });

  it("senha fraca é recusada e o link continua valendo", async () => {
    const email = await registerUser();
    const token = await resetTokenFor(email);
    const weak = await send({
      method: "POST",
      url: "/v1/auth/password/reset",
      payload: { token, password: "1234567890" },
    });
    expect(weak.statusCode).toBe(400);
    expect(weak.json().errors[0].field).toBe("body.password");
    const ok = await send({
      method: "POST",
      url: "/v1/auth/password/reset",
      payload: { token, password: NEW_PASSWORD },
    });
    expect(ok.statusCode).toBe(200);
  });

  it("link é de uso único, expira e um novo pedido anula o anterior", async () => {
    const email = await registerUser();
    const first = await resetTokenFor(email);
    const second = await resetTokenFor(email);
    const old = await send({
      method: "POST",
      url: "/v1/auth/password/reset",
      payload: { token: first, password: NEW_PASSWORD },
    });
    expect(old.json().code).toBe("invalid_token");

    await prisma.passwordResetToken.update({
      where: { tokenHash: hashToken(second) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await send({
      method: "POST",
      url: "/v1/auth/password/reset",
      payload: { token: second, password: NEW_PASSWORD },
    });
    expect(expired.json().code).toBe("invalid_token");

    const third = await resetTokenFor(email);
    const used = {
      method: "POST" as const,
      url: "/v1/auth/password/reset",
      payload: { token: third, password: NEW_PASSWORD },
    };
    expect((await send(used)).statusCode).toBe(200);
    expect((await send(used)).json().code).toBe("invalid_token");
  });
});

describe("trocar senha logado", () => {
  it("exige a senha atual correta e uma senha nova diferente", async () => {
    const email = await registerUser();
    const { token, csrf } = await loginAs(email);
    const wrong = await send({
      method: "POST",
      url: "/v1/auth/password/change",
      headers: authed(token, csrf),
      payload: { currentPassword: "Errada-errada-1", newPassword: NEW_PASSWORD },
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().errors[0].field).toBe("body.currentPassword");
    const same = await send({
      method: "POST",
      url: "/v1/auth/password/change",
      headers: authed(token, csrf),
      payload: { currentPassword: PASSWORD, newPassword: PASSWORD },
    });
    expect(same.statusCode).toBe(400);
    expect(same.json().errors[0].field).toBe("body.newPassword");
  });

  it("sem token CSRF: 403; sem sessão: 401", async () => {
    const { token } = await loginAs(await registerUser());
    const payload = { currentPassword: PASSWORD, newPassword: NEW_PASSWORD };
    const noCsrf = await send({
      method: "POST",
      url: "/v1/auth/password/change",
      headers: authed(token),
      payload,
    });
    expect(noCsrf.statusCode).toBe(403);
    const anon = await send({ method: "POST", url: "/v1/auth/password/change", payload });
    expect(anon.statusCode).toBe(401);
  });

  it("troca a senha, mantém esta sessão, encerra as outras e avisa por e-mail", async () => {
    const email = await registerUser();
    const current = await loginAs(email);
    const other = await loginAs(email);
    const res = await send({
      method: "POST",
      url: "/v1/auth/password/change",
      headers: authed(current.token, current.csrf),
      payload: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    expect(await isLoggedIn(current.token)).toBe(true);
    expect(await isLoggedIn(other.token)).toBe(false);
    expect((await loginAs(email, NEW_PASSWORD)).res.statusCode).toBe(200);
    expect(await mailWithSubject(email, /Sua senha foi alterada/)).toHaveLength(1);
  });
});

describe("trocar e-mail", () => {
  async function requestChange(
    token: string,
    csrf: string,
    newEmail: string,
    currentPassword = PASSWORD,
  ) {
    return send({
      method: "POST",
      url: "/v1/auth/email/change",
      headers: authed(token, csrf),
      payload: { newEmail, currentPassword },
    });
  }

  it("só troca depois de confirmar; avisa o endereço antigo no pedido e na troca", async () => {
    const oldEmail = await registerUser();
    const newEmail = uniqueEmail("novo");
    const { token, csrf } = await loginAs(oldEmail);

    const res = await requestChange(token, csrf, newEmail);
    expect(res.statusCode).toBe(202);
    expect(await prisma.user.findUnique({ where: { email: oldEmail } })).not.toBeNull();
    expect(await mailWithSubject(oldEmail, /Pedido de troca de e-mail/)).toHaveLength(1);
    const confirmMail = (await mailWithSubject(newEmail, /Confirme seu novo e-mail/)).at(-1);
    expect(confirmMail?.text).toContain(`${ORIGIN}/confirmar-novo-email#token=`);
    // O aviso ao endereço antigo mostra o novo mascarado, não completo.
    const notice = (await mailWithSubject(oldEmail, /Pedido de troca/))[0]?.text ?? "";
    expect(notice).not.toContain(newEmail);

    const confirmToken = tokenFrom(confirmMail?.text ?? "");
    const ok = await send({
      method: "POST",
      url: "/v1/auth/email/confirm",
      payload: { token: confirmToken },
    });
    expect(ok.statusCode).toBe(200);
    expect(await prisma.user.findUnique({ where: { email: oldEmail } })).toBeNull();
    const user = await prisma.user.findUniqueOrThrow({ where: { email: newEmail } });
    expect(user.emailVerifiedAt).not.toBeNull();
    expect(await mailWithSubject(oldEmail, /e-mail da sua conta foi alterado/)).toHaveLength(1);
    expect((await loginAs(newEmail)).res.statusCode).toBe(200);
    expect((await loginAs(oldEmail)).res.statusCode).toBe(401);

    const reused = await send({
      method: "POST",
      url: "/v1/auth/email/confirm",
      payload: { token: confirmToken },
    });
    expect(reused.json().code).toBe("invalid_token");
  });

  it("exige a senha atual e um e-mail diferente", async () => {
    const email = await registerUser();
    const { token, csrf } = await loginAs(email);
    const wrong = await requestChange(token, csrf, uniqueEmail(), "Errada-errada-1");
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().errors[0].field).toBe("body.currentPassword");
    const same = await requestChange(token, csrf, email);
    expect(same.statusCode).toBe(400);
    expect(same.json().errors[0].field).toBe("body.newEmail");
  });

  it("e-mail de outra conta: mesma resposta, nada é enviado ao outro endereço", async () => {
    const takenEmail = await registerUser();
    const before = (await emailsTo(takenEmail)).length;
    const email = await registerUser();
    const { token, csrf } = await loginAs(email);
    const free = await requestChange(token, csrf, uniqueEmail());
    const taken = await requestChange(token, csrf, takenEmail);
    expect(taken.statusCode).toBe(202);
    expect(taken.json()).toEqual(free.json());
    expect(await emailsTo(takenEmail)).toHaveLength(before);
  });

  it("link perde a validade se outra conta passar a usar o endereço", async () => {
    const email = await registerUser();
    const newEmail = uniqueEmail("disputado");
    const { token, csrf } = await loginAs(email);
    await requestChange(token, csrf, newEmail);
    const confirmToken = tokenFrom(
      (await mailWithSubject(newEmail, /Confirme seu novo e-mail/)).at(-1)?.text ?? "",
    );
    await registerUser(newEmail);
    const res = await send({
      method: "POST",
      url: "/v1/auth/email/confirm",
      payload: { token: confirmToken },
    });
    expect(res.json().code).toBe("invalid_token");
    expect(await prisma.user.findUnique({ where: { email } })).not.toBeNull();
  });
});

describe("alerta de novo dispositivo", () => {
  const FIREFOX_MAC =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 14.5; rv:132.0) Gecko/20100101 Firefox/132.0";

  it("avisa só quando um navegador desconhecido entra (não no primeiro acesso)", async () => {
    const email = await registerUser();
    await loginAs(email);
    await loginAs(email);
    expect(await mailWithSubject(email, /Novo acesso/)).toHaveLength(0);

    const res = await send({
      method: "POST",
      url: "/v1/auth/login",
      headers: { origin: ORIGIN, "user-agent": FIREFOX_MAC },
      payload: { email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    const alerts = await mailWithSubject(email, /Novo acesso/);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.text).toContain("Firefox no macOS");
    expect(alerts[0]?.text).toContain("/esqueci-a-senha");
  });
});
