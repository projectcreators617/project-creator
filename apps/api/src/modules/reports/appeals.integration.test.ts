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
const REASON = "O post é meu e as pessoas da foto autorizaram por escrito.";
const NOTE = "Autorização conferida, o post volta ao ar";

async function removedPost() {
  const moderator = await adminSession("ADMIN", ["MODERATOR"]);
  const creator = await creatorSession();
  const post = await prisma.post.create({
    data: {
      creatorId: creator.creatorId,
      title: "Post contestado",
      status: "PUBLISHED",
      visibility: "PUBLIC",
      publishedAt: new Date(),
    },
  });
  const reporter = await verifiedSession();
  const created = await send({
    method: "POST",
    url: "/v1/reports",
    headers: authed(reporter.token, reporter.csrf),
    payload: {
      target: { type: "POST", postId: post.id },
      category: "PRIVACY",
      description: "O post mostra dados pessoais de outra pessoa sem autorização.",
    },
  });
  expect(created.statusCode).toBe(201);
  const report = await prisma.report.findUniqueOrThrow({
    where: { protocol: created.json().protocol },
  });
  const decided = await send({
    method: "POST",
    url: `/v1/admin/reports/${report.id}/decision`,
    headers: authed(moderator.token, moderator.csrf),
    payload: { action: "REMOVE_POST", note: "Exposição de dados pessoais de terceiros" },
  });
  expect(decided.statusCode).toBe(200);
  return { moderator, creator, post, report };
}

function call(s: Session, method: "GET" | "POST", url: string, payload?: object) {
  return send({
    method,
    url: `/v1${url}`,
    headers: authed(s.token, method === "POST" ? s.csrf : undefined),
    ...(payload ? { payload: payload as Record<string, unknown> } : {}),
  });
}

describe("contestação de retirada (§15.2)", () => {
  it("criador contesta uma vez; quem retirou não decide; outro moderador devolve o post", async () => {
    const { moderator, creator, post, report } = await removedPost();

    const listed = await call(creator, "GET", "/me/creator/removed-posts");
    expect(listed.statusCode).toBe(200);
    expect(listed.json().posts).toEqual([
      expect.objectContaining({
        reportId: report.id,
        postId: post.id,
        canAppeal: true,
        appeal: null,
      }),
    ]);

    const url = `/me/creator/removed-posts/${report.id}/appeal`;
    expect((await call(creator, "POST", url, { reason: "curto" })).statusCode).toBe(400);
    // Só o próprio criador.
    const stranger = await creatorSession();
    expect((await call(stranger, "POST", url, { reason: REASON })).statusCode).toBe(404);

    const appealed = await call(creator, "POST", url, { reason: REASON });
    expect(appealed.statusCode).toBe(201);
    expect(appealed.json().posts[0]).toMatchObject({
      canAppeal: false,
      appeal: { status: "PENDING", reason: REASON },
    });
    expect((await call(creator, "POST", url, { reason: REASON })).statusCode).toBe(409);

    const appeal = await prisma.moderationAppeal.findUniqueOrThrow({
      where: { reportId: report.id },
    });
    const decisionUrl = `/admin/appeals/${appeal.id}/decision`;
    const reverse = { decision: "REVERSE", note: NOTE };

    // Quem retirou vê a contestação, mas não decide (o banco também recusa).
    const queue = (await call(moderator, "GET", "/admin/appeals")).json().appeals;
    expect(queue.find((a: { id: string }) => a.id === appeal.id)).toMatchObject({
      canDecide: false,
    });
    expect((await call(moderator, "POST", decisionUrl, reverse)).statusCode).toBe(409);
    const resolver = (await prisma.report.findUniqueOrThrow({ where: { id: report.id } }))
      .resolvedByUserId;
    await expect(
      prisma.moderationAppeal.update({
        where: { id: appeal.id },
        data: {
          status: "REVERSED",
          decidedByUserId: resolver,
          decidedAt: new Date(),
          decisionNote: NOTE,
        },
      }),
    ).rejects.toThrow();

    // Suporte só consulta.
    const support = await adminSession("ADMIN", ["SUPPORT"]);
    expect((await call(support, "POST", decisionUrl, reverse)).statusCode).toBe(403);

    const reviewer = await adminSession("ADMIN", ["MODERATOR"]);
    const res = await call(reviewer, "POST", decisionUrl, reverse);
    expect(res.statusCode).toBe(204);
    expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "PUBLISHED",
    );
    expect((await call(reviewer, "POST", decisionUrl, reverse)).statusCode).toBe(409);

    const creatorUser = await prisma.creatorProfile.findUniqueOrThrow({
      where: { id: creator.creatorId },
    });
    expect(
      await prisma.notification.count({
        where: { userId: creatorUser.userId, type: "MODERATION_APPEAL_DECIDED" },
      }),
    ).toBe(1);
    expect(
      await prisma.auditLog.count({
        where: { action: "moderation.appeal.decided", resourceId: appeal.id },
      }),
    ).toBe(1);
    expect(
      await prisma.auditLog.count({
        where: { action: "moderation.appeal.created", resourceId: appeal.id },
      }),
    ).toBe(1);
    // Decidida, não muda nem some.
    await expect(prisma.moderationAppeal.delete({ where: { id: appeal.id } })).rejects.toThrow();
  });

  it("manter a retirada deixa o post fora do ar; fora do prazo não contesta", async () => {
    const { creator, post, report } = await removedPost();
    const url = `/me/creator/removed-posts/${report.id}/appeal`;
    expect((await call(creator, "POST", url, { reason: REASON })).statusCode).toBe(201);
    const appeal = await prisma.moderationAppeal.findUniqueOrThrow({
      where: { reportId: report.id },
    });
    const reviewer = await adminSession("ADMIN", ["MODERATOR"]);
    const res = await call(reviewer, "POST", `/admin/appeals/${appeal.id}/decision`, {
      decision: "UPHOLD",
      note: "A retirada continua valendo",
    });
    expect(res.statusCode).toBe(204);
    expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "REMOVED_BY_MODERATION",
    );

    // Outra retirada, decidida há mais tempo que o prazo configurado (14 dias).
    const late = await removedPost();
    await prisma.report.update({
      where: { id: late.report.id },
      data: { resolvedAt: new Date(Date.now() - 15 * 86_400_000) },
    });
    const lateRes = await call(
      late.creator,
      "POST",
      `/me/creator/removed-posts/${late.report.id}/appeal`,
      {
        reason: REASON,
      },
    );
    expect(lateRes.statusCode).toBe(409);
    const lateList = (await call(late.creator, "GET", "/me/creator/removed-posts")).json().posts;
    expect(lateList[0]).toMatchObject({ canAppeal: false, appeal: null });
  });
});
