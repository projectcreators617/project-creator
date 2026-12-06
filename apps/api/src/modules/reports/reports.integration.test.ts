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

const DESCRIPTION = "O perfil usa fotos de outra pessoa sem autorização.";

function report(payload: Record<string, unknown>, session?: { token: string; csrf: string }) {
  return send({
    method: "POST",
    url: "/v1/reports",
    ...(session ? { headers: authed(session.token, session.csrf) } : {}),
    payload,
  });
}

async function publishedPost(creatorId: string, status: "PUBLISHED" | "DRAFT" = "PUBLISHED") {
  return prisma.post.create({
    data: {
      creatorId,
      title: "Post denunciável",
      bodySource: "Texto",
      bodyHtml: "<p>Texto</p>",
      status,
      visibility: "ALL_SUBSCRIBERS",
      publishedAt: status === "PUBLISHED" ? new Date() : null,
    },
  });
}

describe("denúncias", () => {
  it("visitante denuncia perfil e recebe protocolo; fica na auditoria", async () => {
    const creator = await creatorSession();
    const res = await report({
      target: { type: "PROFILE", handle: creator.handle },
      category: "PRIVACY",
      description: DESCRIPTION,
    });
    expect(res.statusCode).toBe(201);
    const { protocol } = res.json() as { protocol: string };
    expect(protocol).toMatch(/^DEN-\d{4}-\d{8}$/);

    const row = await prisma.report.findUniqueOrThrow({ where: { protocol } });
    expect(row).toMatchObject({
      reporterUserId: null,
      targetType: "PROFILE",
      creatorId: creator.creatorId,
      priority: 5,
      status: "OPEN",
    });
    const audit = await prisma.auditLog.findFirst({
      where: { action: "report.created", resourceId: row.id },
    });
    expect(audit?.ipAddress).toBeTruthy();
  });

  it("usuário denuncia post (inclusive exclusivo), recebe aviso e vê em Minhas denúncias", async () => {
    const creator = await creatorSession();
    const post = await publishedPost(creator.creatorId);
    const user = await verifiedSession();
    const payload = {
      target: { type: "POST", postId: post.id },
      category: "MINOR_SAFETY",
      description: DESCRIPTION,
    };
    const first = await report(payload, user);
    expect(first.statusCode).toBe(201);
    // Repetir com a denúncia em aberto devolve o mesmo protocolo.
    const again = await report(payload, user);
    expect(again.json().protocol).toBe(first.json().protocol);
    expect(await prisma.report.count({ where: { postId: post.id } })).toBe(1);

    const row = await prisma.report.findUniqueOrThrow({
      where: { protocol: first.json().protocol },
    });
    expect(row.priority).toBe(1);

    const mine = await send({ method: "GET", url: "/v1/me/reports", headers: authed(user.token) });
    expect(mine.json().reports).toEqual([
      expect.objectContaining({
        protocol: first.json().protocol,
        targetType: "POST",
        creator: { handle: creator.handle, publicName: "Criador Teste" },
        post: { id: post.id, title: "Post denunciável" },
        status: "OPEN",
      }),
    ]);
    const notice = await prisma.notification.findFirst({
      where: { user: { email: user.email }, type: "REPORT_RECEIVED" },
    });
    expect(notice?.body).toContain(first.json().protocol);

    // Outra pessoa não vê a denúncia.
    const other = await verifiedSession();
    const theirs = await send({
      method: "GET",
      url: "/v1/me/reports",
      headers: authed(other.token),
    });
    expect(theirs.json().reports).toEqual([]);
  });

  it("recusa alvo que o visitante não vê e descrição curta", async () => {
    const creator = await creatorSession();
    const draft = await publishedPost(creator.creatorId, "DRAFT");
    const hidden = await report({
      target: { type: "POST", postId: draft.id },
      category: "SPAM",
      description: DESCRIPTION,
    });
    expect(hidden.statusCode).toBe(404);
    const missing = await report({
      target: { type: "PROFILE", handle: "nao_existe_xyz" },
      category: "SPAM",
      description: DESCRIPTION,
    });
    expect(missing.statusCode).toBe(404);
    const short = await report({
      target: { type: "PROFILE", handle: creator.handle },
      category: "SPAM",
      description: "curta",
    });
    expect(short.statusCode).toBe(400);
  });

  it("fila da equipe: só administrador com 2FA, mais urgente primeiro", async () => {
    const creator = await creatorSession();
    const user = await verifiedSession();
    expect(
      (await send({ method: "GET", url: "/v1/admin/reports", headers: authed(user.token) }))
        .statusCode,
    ).toBe(403);

    await report({
      target: { type: "PROFILE", handle: creator.handle },
      category: "SPAM",
      description: DESCRIPTION,
    });
    await report({
      target: { type: "PROFILE", handle: creator.handle },
      category: "VIOLENCE_THREAT",
      description: DESCRIPTION,
    });
    const admin = await adminSession();
    const res = await send({
      method: "GET",
      url: "/v1/admin/reports",
      headers: authed(admin.token),
    });
    expect(res.statusCode).toBe(200);
    const priorities = (res.json().reports as { priority: number }[]).map((r) => r.priority);
    expect(priorities).toEqual([...priorities].sort((a, b) => a - b));
    const ours = (
      res.json().reports as {
        creator: { handle: string };
        category: string;
        reporterKind: string;
      }[]
    ).filter((r) => r.creator.handle === creator.handle);
    expect(ours.map((r) => r.category)).toEqual(["VIOLENCE_THREAT", "SPAM"]);
    expect(ours[0]?.reporterKind).toBe("VISITOR");
  });
});
