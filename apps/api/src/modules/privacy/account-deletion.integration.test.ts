import { describe, expect, it } from "vitest";
import {
  adminSession,
  authed,
  COOKIE,
  creatorSession,
  emailsTo,
  loginAs,
  PASSWORD,
  prisma,
  send,
  setupAuthHarness,
  verifiedSession,
} from "../../test/auth-harness.js";

setupAuthHarness();

function remove(session: { token: string; csrf: string }, payload: Record<string, unknown>) {
  return send({
    method: "POST",
    url: "/v1/me/account/delete",
    headers: authed(session.token, session.csrf),
    payload,
  });
}

const valid = { currentPassword: PASSWORD, confirmation: "EXCLUIR" };

describe("exclusão da conta pelo titular", () => {
  it("confere confirmação e senha, anonimiza, encerra sessões e avisa o e-mail antigo", async () => {
    const user = await verifiedSession();
    await prisma.dataExport.create({
      data: { user: { connect: { email: user.email } } },
    });

    expect((await remove(user, { ...valid, confirmation: "sim" })).statusCode).toBe(400);
    expect((await remove(user, { ...valid, currentPassword: "senha-errada-123" })).statusCode).toBe(
      400,
    );

    const res = await remove(user, valid);
    expect(res.statusCode).toBe(204);
    expect(res.cookies.find((c) => c.name === COOKIE)?.value).toBe("");

    const row = await prisma.user.findFirstOrThrow({
      where: {
        auditLogs: { some: { action: "privacy.account.deleted" } },
        deletedAt: { not: null },
      },
      orderBy: { deletedAt: "desc" },
    });
    expect(row.email).toMatch(/^excluida-.+@anonimo\.invalid$/);
    expect(row.displayName).toBe("Conta excluída");
    expect(await prisma.session.count({ where: { userId: row.id, revokedAt: null } })).toBe(0);
    expect(
      await prisma.session.count({ where: { userId: row.id, ipAddress: { not: null } } }),
    ).toBe(0);
    expect(await prisma.dataExport.count({ where: { userId: row.id, status: "PENDING" } })).toBe(0);

    // A sessão antiga não vale mais e o e-mail antigo não entra.
    const me = await send({ method: "GET", url: "/v1/auth/session", headers: authed(user.token) });
    expect(me.statusCode).toBe(401);
    expect((await loginAs(user.email)).res.statusCode).toBe(401);
    expect((await emailsTo(user.email)).some((m) => m.subject.startsWith("Conta excluída"))).toBe(
      true,
    );
  });

  it("criador: posts saem, perfil fecha com o @ reservado e some da página pública", async () => {
    const creator = await creatorSession();
    await prisma.post.create({
      data: {
        creatorId: creator.creatorId,
        status: "PUBLISHED",
        title: "Post de despedida",
        publishedAt: new Date(),
      },
    });
    const removed = await prisma.post.create({
      data: { creatorId: creator.creatorId, status: "REMOVED_BY_MODERATION", title: "Evidência" },
    });

    expect((await remove(creator, valid)).statusCode).toBe(204);

    const profile = await prisma.creatorProfile.findUniqueOrThrow({
      where: { id: creator.creatorId },
    });
    expect(profile).toMatchObject({
      handle: creator.handle,
      status: "CLOSED",
      publicName: "Perfil removido",
      bio: null,
    });
    expect(
      await prisma.post.count({
        where: { creatorId: creator.creatorId, deletedAt: null, status: "PUBLISHED" },
      }),
    ).toBe(0);
    // Retirado pela moderação fica como evidência (§15).
    expect((await prisma.post.findUniqueOrThrow({ where: { id: removed.id } })).deletedAt).toBe(
      null,
    );
    const page = await send({ method: "GET", url: `/v1/creators/${creator.handle}` });
    expect(page.statusCode).toBe(404);
  });

  it("equipe administrativa não se exclui por aqui", async () => {
    const admin = await adminSession();
    const res = await remove(admin, valid);
    expect(res.statusCode).toBe(409);
    expect((await prisma.user.findUniqueOrThrow({ where: { email: admin.email } })).deletedAt).toBe(
      null,
    );
  });

  it("com verificação em duas etapas, pede o código", async () => {
    // A sessão de admin já vem com 2FA; vira usuário comum para testar só o código.
    const session = await adminSession();
    await prisma.user.update({
      where: { email: session.email },
      data: { role: "USER", adminRoles: [] },
    });
    expect((await remove(session, valid)).statusCode).toBe(400);
    expect((await remove(session, { ...valid, code: "000000" })).statusCode).toBe(400);
  });
});
