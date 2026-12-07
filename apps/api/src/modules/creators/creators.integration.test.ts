import { describe, expect, it } from "vitest";
import { uniqueEmail } from "@pc/db/testing";
import {
  adminSession,
  authed,
  emailsTo,
  loginAs,
  prisma,
  registerUser,
  send,
  setupAuthHarness,
  tokenFrom,
  verifiedSession,
} from "../../test/auth-harness.js";

setupAuthHarness();

/**
 * A fila do admin mostra as 100 candidaturas pendentes mais antigas. Sobras de rodadas
 * anteriores (mais de 10 minutos) saem da fila para não esconder a deste teste; as de
 * testes rodando agora, em paralelo, ficam.
 */
async function withdrawStaleApplications() {
  await prisma.creatorApplication.updateMany({
    where: { status: "PENDING", createdAt: { lt: new Date(Date.now() - 10 * 60_000) } },
    data: { status: "WITHDRAWN" },
  });
}

function uniqueHandle(prefix = "cr"): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function applicationBody(overrides: Record<string, unknown> = {}) {
  return {
    desiredHandle: uniqueHandle(),
    pitch: "Aulas semanais de violão para iniciantes, com partituras.",
    links: [{ label: "Portfólio", url: "https://exemplo.com/portfolio" }],
    categorySlugs: ["musica", "educacao-e-cursos"],
    ...overrides,
  };
}

async function apply(session: { token: string; csrf: string }, body = applicationBody()) {
  return send({
    method: "POST",
    url: "/v1/me/creator/application",
    headers: authed(session.token, session.csrf),
    payload: body,
  });
}

describe("categorias", () => {
  it("lista as categorias ativas sem login", async () => {
    const res = await send({ method: "GET", url: "/v1/categories" });
    expect(res.statusCode).toBe(200);
    const slugs = res.json().categories.map((c: { slug: string }) => c.slug);
    expect(slugs).toContain("musica");
    expect(slugs).toHaveLength(12);
  });
});

describe("candidatura de criador", () => {
  it("exige login e e-mail confirmado", async () => {
    expect((await send({ method: "GET", url: "/v1/me/creator" })).statusCode).toBe(401);
    const unverified = await loginAs(await registerUser());
    const res = await apply(unverified);
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("email_not_verified");
  });

  it("registra a candidatura, avisa por e-mail e mostra o status", async () => {
    const session = await verifiedSession();
    const body = applicationBody();
    const res = await apply(session, body);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: "PENDING", desiredHandle: body.desiredHandle });

    const status = await send({
      method: "GET",
      url: "/v1/me/creator",
      headers: authed(session.token),
    });
    expect(status.json()).toMatchObject({
      creatorHandle: null,
      application: { status: "PENDING" },
    });
    const mails = await emailsTo(session.email);
    expect(mails.some((m) => /Recebemos sua candidatura/.test(m.subject))).toBe(true);
  });

  it("recusa segunda candidatura em análise, @ reservado, link sem https e categoria inválida", async () => {
    const session = await verifiedSession();
    expect((await apply(session)).statusCode).toBe(201);
    const again = await apply(session);
    expect(again.statusCode).toBe(409);

    const other = await verifiedSession();
    const reserved = await apply(other, applicationBody({ desiredHandle: "suporte" }));
    expect(reserved.statusCode).toBe(400);
    expect(reserved.json().errors[0].field).toBe("body.desiredHandle");

    const http = await apply(
      other,
      applicationBody({ links: [{ label: "Site", url: "http://exemplo.com" }] }),
    );
    expect(http.statusCode).toBe(400);

    const script = await apply(
      other,
      applicationBody({ links: [{ label: "x", url: "javascript:alert(1)" }] }),
    );
    expect(script.statusCode).toBe(400);

    const unknown = await apply(other, applicationBody({ categorySlugs: ["inexistente"] }));
    expect(unknown.statusCode).toBe(400);
  });

  it("permite retirar a candidatura e enviar outra", async () => {
    const session = await verifiedSession();
    await apply(session);
    const withdraw = await send({
      method: "POST",
      url: "/v1/me/creator/application/withdraw",
      headers: authed(session.token, session.csrf),
    });
    expect(withdraw.statusCode).toBe(200);
    expect((await apply(session)).statusCode).toBe(201);
  });
});

describe("revisão pelo admin", () => {
  it("só administrador com 2FA vê a fila", async () => {
    const user = await verifiedSession();
    const res = await send({
      method: "GET",
      url: "/v1/admin/creator-applications",
      headers: authed(user.token),
    });
    expect(res.statusCode).toBe(403);
  });

  it("aprovar cria o perfil, promove a criador, audita e avisa", async () => {
    const admin = await adminSession();
    const candidate = await verifiedSession();
    const body = applicationBody();
    const application = (await apply(candidate, body)).json();
    await withdrawStaleApplications();

    const queue = await send({
      method: "GET",
      url: "/v1/admin/creator-applications?status=PENDING",
      headers: authed(admin.token),
    });
    expect(queue.statusCode).toBe(200);
    expect(queue.json().applications.map((a: { id: string }) => a.id)).toContain(application.id);

    const approve = await send({
      method: "POST",
      url: `/v1/admin/creator-applications/${application.id}/approve`,
      headers: authed(admin.token, admin.csrf),
    });
    expect(approve.statusCode).toBe(200);
    expect(approve.json()).toEqual({ handle: body.desiredHandle });

    const user = await prisma.user.findUniqueOrThrow({
      where: { email: candidate.email },
      include: { creatorProfile: { include: { categories: true } } },
    });
    expect(user.role).toBe("CREATOR");
    expect(user.creatorProfile).toMatchObject({ handle: body.desiredHandle, status: "ONBOARDING" });
    expect(user.creatorProfile?.categories).toHaveLength(2);
    // Aviso na central, além do e-mail.
    const notice = await prisma.notification.findFirst({
      where: { userId: user.id, type: "CREATOR_APPLICATION_APPROVED" },
    });
    expect(notice?.link).toBe("/criador");

    const audit = await prisma.auditLog.findFirst({
      where: { action: "creator.application.approved", resourceId: application.id },
    });
    expect(audit?.actorType).toBe("ADMIN");
    const mails = await emailsTo(candidate.email);
    expect(mails.some((m) => /aprovada/.test(m.subject))).toBe(true);

    // Decisão é única.
    const twice = await send({
      method: "POST",
      url: `/v1/admin/creator-applications/${application.id}/reject`,
      headers: authed(admin.token, admin.csrf),
      payload: { reason: "Tarde demais" },
    });
    expect(twice.statusCode).toBe(409);
  });

  it("recusar exige motivo e envia o motivo ao candidato", async () => {
    const admin = await adminSession();
    const candidate = await verifiedSession();
    const application = (await apply(candidate)).json();
    const noReason = await send({
      method: "POST",
      url: `/v1/admin/creator-applications/${application.id}/reject`,
      headers: authed(admin.token, admin.csrf),
      payload: { reason: "  " },
    });
    expect(noReason.statusCode).toBe(400);

    const reject = await send({
      method: "POST",
      url: `/v1/admin/creator-applications/${application.id}/reject`,
      headers: authed(admin.token, admin.csrf),
      payload: { reason: "Faltam exemplos do conteúdo." },
    });
    expect(reject.statusCode).toBe(200);
    const mail = (await emailsTo(candidate.email)).find((m) => /Resposta/.test(m.subject));
    expect(mail?.text).toContain("Faltam exemplos do conteúdo.");
    const user = await prisma.user.findUniqueOrThrow({ where: { email: candidate.email } });
    expect(user.role).toBe("USER");
    expect(
      await prisma.auditLog.count({
        where: { action: "creator.application.rejected", resourceId: application.id },
      }),
    ).toBe(1);
  });

  it("não aprova se o @ foi ocupado enquanto a candidatura esperava", async () => {
    const admin = await adminSession();
    const handle = uniqueHandle();
    const first = await verifiedSession();
    const second = await verifiedSession();
    const a = (await apply(first, applicationBody({ desiredHandle: handle }))).json();
    const b = (await apply(second, applicationBody({ desiredHandle: handle }))).json();
    const ok = await send({
      method: "POST",
      url: `/v1/admin/creator-applications/${a.id}/approve`,
      headers: authed(admin.token, admin.csrf),
    });
    expect(ok.statusCode).toBe(200);
    const taken = await send({
      method: "POST",
      url: `/v1/admin/creator-applications/${b.id}/approve`,
      headers: authed(admin.token, admin.csrf),
    });
    expect(taken.statusCode).toBe(400);
    const stillPending = await prisma.creatorApplication.findUniqueOrThrow({ where: { id: b.id } });
    expect(stillPending.status).toBe("PENDING");
  });
});

describe("convite", () => {
  async function invite(email: string) {
    const admin = await adminSession();
    const res = await send({
      method: "POST",
      url: "/v1/admin/creator-invites",
      headers: authed(admin.token, admin.csrf),
      payload: { email },
    });
    expect(res.statusCode).toBe(202);
    const adminId = (await prisma.user.findUniqueOrThrow({ where: { email: admin.email } })).id;
    expect(
      await prisma.auditLog.count({
        where: { action: "creator.invite.created", actorUserId: adminId },
      }),
    ).toBe(1);
    const mail = (await emailsTo(email)).find((m) => /Convite/.test(m.subject));
    expect(mail?.text).toContain("/convite-criador#token=");
    return tokenFrom(mail?.text ?? "");
  }

  async function accept(session: { token: string; csrf: string }, token: string) {
    return send({
      method: "POST",
      url: "/v1/me/creator/invite/accept",
      headers: authed(session.token, session.csrf),
      payload: { token, desiredHandle: uniqueHandle("inv") },
    });
  }

  it("vale só para o e-mail convidado e só uma vez", async () => {
    const email = uniqueEmail();
    const token = await invite(email);

    const stranger = await verifiedSession();
    expect((await accept(stranger, token)).statusCode).toBe(400);

    const invited = await verifiedSession(email);
    const ok = await accept(invited, token);
    expect(ok.statusCode).toBe(201);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.role).toBe("CREATOR");

    const reuse = await accept(await verifiedSession(), token);
    expect(reuse.statusCode).toBe(400);
  });

  it("convite expirado não vale", async () => {
    const email = uniqueEmail();
    const token = await invite(email);
    await prisma.creatorInvite.updateMany({
      where: { email },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const invited = await verifiedSession(email);
    expect((await accept(invited, token)).statusCode).toBe(400);
  });
});
