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
const DESCRIPTION = "O post mostra dados pessoais de outra pessoa sem autorização.";
const NOTE = "Exposição de dados pessoais de terceiros";

async function publishedPost(creatorId: string) {
  return prisma.post.create({
    data: {
      creatorId,
      title: "Post denunciado",
      bodySource: "Texto",
      bodyHtml: "<p>Texto</p>",
      status: "PUBLISHED",
      visibility: "PUBLIC",
      publishedAt: new Date(),
    },
  });
}

async function reportPost(postId: string, session: Session) {
  const res = await send({
    method: "POST",
    url: "/v1/reports",
    headers: authed(session.token, session.csrf),
    payload: { target: { type: "POST", postId }, category: "PRIVACY", description: DESCRIPTION },
  });
  expect(res.statusCode).toBe(201);
  return prisma.report.findUniqueOrThrow({ where: { protocol: res.json().protocol } });
}

function decide(s: Session, id: string, payload: object) {
  return send({
    method: "POST",
    url: `/v1/admin/reports/${id}/decision`,
    headers: authed(s.token, s.csrf),
    payload,
  });
}

describe("moderação das denúncias (§15.2, ADR 0030)", () => {
  it("retirar post com advertência: post fora do ar, denúncias do post resolvidas, avisos e auditoria", async () => {
    const moderator = await adminSession("ADMIN", ["MODERATOR"]);
    const creator = await creatorSession();
    const post = await publishedPost(creator.creatorId);
    const [first, second] = [await verifiedSession(), await verifiedSession()];
    const report = await reportPost(post.id, first);
    const other = await reportPost(post.id, second);

    const res = await decide(moderator, report.id, {
      action: "REMOVE_POST",
      warn: true,
      note: NOTE,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      status: "RESOLVED",
      resolution: "REMOVE_POST",
      alsoResolved: 1,
      creatorWarnings: 1,
      warningLimitReached: false,
    });

    expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "REMOVED_BY_MODERATION",
    );
    expect((await prisma.report.findUniqueOrThrow({ where: { id: other.id } })).status).toBe(
      "RESOLVED",
    );
    expect((await send({ method: "GET", url: `/v1/posts/${post.id}` })).statusCode).toBe(404);

    const creatorNotices = await prisma.notification.findMany({
      where: {
        userId: creator.userId,
        type: { in: ["MODERATION_POST_REMOVED", "MODERATION_WARNING"] },
      },
    });
    expect(creatorNotices).toHaveLength(2);
    expect(creatorNotices.every((n) => n.body.includes(NOTE))).toBe(true);
    for (const reporter of [first, second]) {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: reporter.email } });
      const notice = await prisma.notification.findFirst({
        where: { userId: user.id, type: "REPORT_DECIDED" },
      });
      // Quem denunciou recebe o resultado, nunca a nota interna.
      expect(notice?.body).toContain("retirado do ar");
      expect(notice?.body).not.toContain(NOTE);
    }
    expect(
      await prisma.auditLog.count({
        where: { action: "moderation.report.decided", resourceId: report.id },
      }),
    ).toBe(1);

    const again = await decide(moderator, report.id, { action: "DISMISS", note: NOTE });
    expect(again.statusCode).toBe(409);

    const list = await send({
      method: "GET",
      url: "/v1/admin/reports?status=RESOLVED",
      headers: authed(moderator.token, moderator.csrf),
    });
    const listed = list.json().reports.find((r: { id: string }) => r.id === report.id);
    expect(listed).toMatchObject({
      creatorWarnings: 1,
      decision: { action: "REMOVE_POST", note: NOTE },
    });
  });

  it("advertências acumuladas avisam o limite; suporte não decide; descartar não mexe no post", async () => {
    const moderator = await adminSession("ADMIN", ["MODERATOR"]);
    const support = await adminSession("ADMIN", ["SUPPORT"]);
    const creator = await creatorSession();
    const reporter = await verifiedSession();

    const p0 = await publishedPost(creator.creatorId);
    const r0 = await reportPost(p0.id, reporter);
    expect((await decide(support, r0.id, { action: "DISMISS", note: NOTE })).statusCode).toBe(403);
    const dismissed = await decide(moderator, r0.id, {
      action: "DISMISS",
      note: "Sem violação das regras",
    });
    expect(dismissed.json()).toMatchObject({ status: "DISMISSED", creatorWarnings: 0 });
    expect((await prisma.post.findUniqueOrThrow({ where: { id: p0.id } })).status).toBe(
      "PUBLISHED",
    );

    let last: { creatorWarnings: number; warningLimitReached: boolean } | null = null;
    for (let i = 0; i < 3; i += 1) {
      const post = await publishedPost(creator.creatorId);
      const r = await reportPost(post.id, reporter);
      last = (await decide(moderator, r.id, { action: "WARN", note: NOTE })).json();
    }
    // Padrão do seed: 3 advertências.
    expect(last).toMatchObject({ creatorWarnings: 3, warningLimitReached: true });

    await expect(
      prisma.creatorWarning.deleteMany({ where: { creatorId: creator.creatorId } }),
    ).rejects.toThrow();
  });
});
