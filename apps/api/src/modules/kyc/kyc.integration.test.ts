import { describe, expect, it } from "vitest";
import {
  authed,
  creatorSession,
  emailsTo,
  prisma,
  send,
  setupAuthHarness,
  verifiedSession,
} from "../../test/auth-harness.js";
import { SANDBOX_REJECTION_REASON } from "./kyc.service.js";

setupAuthHarness();

type Session = { token: string; csrf: string };

function status(session: Session) {
  return send({ method: "GET", url: "/v1/me/creator/kyc", headers: authed(session.token) });
}

function start(session: Session) {
  return send({
    method: "POST",
    url: "/v1/me/creator/kyc",
    headers: authed(session.token, session.csrf),
  });
}

function decide(session: Session, decision: "APPROVED" | "REJECTED") {
  return send({
    method: "POST",
    url: "/v1/me/creator/kyc/sandbox-decision",
    headers: authed(session.token, session.csrf),
    payload: { decision },
  });
}

describe("verificação de identidade (sandbox)", () => {
  it("quem não é criador não verifica", async () => {
    const user = await verifiedSession();
    expect((await status(user)).statusCode).toBe(403);
    expect((await start(user)).statusCode).toBe(403);
  });

  it("começa sem verificação, inicia uma só vez e exige CSRF", async () => {
    const creator = await creatorSession();
    expect((await status(creator)).json()).toMatchObject({
      state: "NONE",
      sandbox: true,
      startedAt: null,
    });

    const noCsrf = await send({
      method: "POST",
      url: "/v1/me/creator/kyc",
      headers: authed(creator.token),
    });
    expect(noCsrf.statusCode).toBe(403);

    const first = await start(creator);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ state: "PENDING", decidedAt: null });
    // Clique repetido: devolve a mesma verificação, sem criar outra.
    const again = await start(creator);
    expect(again.json().startedAt).toBe(first.json().startedAt);
    const rows = await prisma.kycVerification.count({ where: { creatorId: creator.creatorId } });
    expect(rows).toBe(1);

    const audit = await prisma.auditLog.findFirst({
      where: { action: "kyc.started", actorUserId: creator.userId },
    });
    expect(audit).not.toBeNull();
  });

  it("simular sem verificação em andamento é recusado", async () => {
    const creator = await creatorSession();
    expect((await decide(creator, "APPROVED")).statusCode).toBe(409);
  });

  it("aprovada: libera exclusivo, ativa o perfil e avisa por e-mail", async () => {
    const creator = await creatorSession();
    await start(creator);
    const res = await decide(creator, "APPROVED");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ state: "APPROVED", rejectionReason: null });
    expect(res.json().decidedAt).not.toBeNull();

    const profile = await prisma.creatorProfile.findUniqueOrThrow({
      where: { id: creator.creatorId },
    });
    expect(profile.kycApprovedAt).not.toBeNull();
    expect(profile.status).toBe("ACTIVE");

    const emails = await emailsTo(creator.email);
    expect(emails.some((email) => /verificada/i.test(email.subject))).toBe(true);
    const audit = await prisma.auditLog.findFirst({
      where: { action: "kyc.approved", resourceType: "KycVerification" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit?.actorType).toBe("SYSTEM");
    const notice = await prisma.notification.findFirst({
      where: { userId: creator.userId, type: "KYC_APPROVED" },
    });
    expect(notice).not.toBeNull();

    // Já verificada: nem nova verificação, nem nova decisão.
    expect((await start(creator)).statusCode).toBe(409);
    expect((await decide(creator, "REJECTED")).statusCode).toBe(409);
  });

  it("recusada: mostra o motivo, avisa e permite tentar de novo", async () => {
    const creator = await creatorSession();
    await start(creator);
    const res = await decide(creator, "REJECTED");
    expect(res.json()).toMatchObject({
      state: "REJECTED",
      rejectionReason: SANDBOX_REJECTION_REASON,
    });
    const profile = await prisma.creatorProfile.findUniqueOrThrow({
      where: { id: creator.creatorId },
    });
    expect(profile.kycApprovedAt).toBeNull();
    expect(profile.status).toBe("ONBOARDING");
    const emails = await emailsTo(creator.email);
    expect(emails.some((email) => email.text.includes(SANDBOX_REJECTION_REASON))).toBe(true);

    const retry = await start(creator);
    expect(retry.json()).toMatchObject({ state: "PENDING", rejectionReason: null });
    expect(await prisma.kycVerification.count({ where: { creatorId: creator.creatorId } })).toBe(2);
  });

  it("criador suspenso não inicia verificação", async () => {
    const creator = await creatorSession();
    await prisma.creatorProfile.update({
      where: { id: creator.creatorId },
      data: { status: "SUSPENDED" },
    });
    expect((await start(creator)).statusCode).toBe(403);
  });

  it("um criador não vê nem decide a verificação de outro", async () => {
    const owner = await creatorSession();
    const other = await creatorSession();
    await start(owner);
    expect((await status(other)).json().state).toBe("NONE");
    expect((await decide(other, "APPROVED")).statusCode).toBe(409);
    expect((await status(owner)).json().state).toBe("PENDING");
  });
});
