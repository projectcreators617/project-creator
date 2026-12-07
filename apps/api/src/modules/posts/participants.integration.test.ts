import { describe, expect, it } from "vitest";
import {
  authed,
  creatorSession,
  prisma,
  send,
  setupAuthHarness,
  verifiedSession,
} from "../../test/auth-harness.js";
import { listReportsForReview } from "../reports/reports.service.js";

setupAuthHarness();

type Session = { token: string; csrf: string };

function draft(overrides: Record<string, unknown> = {}) {
  return {
    title: "Post com convidada",
    body: "Gravação com a Ana.",
    visibility: "PUBLIC",
    rating: "GENERAL",
    previewTitle: null,
    previewText: null,
    previewImageId: null,
    mediaIds: [],
    ...overrides,
  };
}

async function readyCreator() {
  const creator = await creatorSession();
  const status = await send({
    method: "GET",
    url: "/v1/me/content-policy",
    headers: authed(creator.token),
  });
  await send({
    method: "POST",
    url: "/v1/me/content-policy/accept",
    headers: authed(creator.token, creator.csrf),
    payload: { version: status.json().version },
  });
  return creator;
}

async function addParticipant(session: Session, name = "Ana Souza") {
  const res = await send({
    method: "POST",
    url: "/v1/me/participants",
    headers: authed(session.token, session.csrf),
    payload: { participantName: name, adultDeclared: true, authorizationDeclared: true },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string; participantName: string; revokedAt: string | null };
}

function savePost(session: Session, payload: Record<string, unknown>, id?: string) {
  return send({
    method: id ? "PUT" : "POST",
    url: id ? `/v1/me/posts/${id}` : "/v1/me/posts",
    headers: authed(session.token, session.csrf),
    payload,
  });
}

function publish(session: Session, id: string) {
  return send({
    method: "POST",
    url: `/v1/me/posts/${id}/publish`,
    headers: authed(session.token, session.csrf),
    payload: { scheduledAt: null },
  });
}

describe("autorizações de quem aparece no conteúdo (§15.1)", () => {
  it("exige as duas declarações; só criador registra; ninguém vê as do outro", async () => {
    const creator = await readyCreator();
    const missing = await send({
      method: "POST",
      url: "/v1/me/participants",
      headers: authed(creator.token, creator.csrf),
      payload: { participantName: "Ana", adultDeclared: true, authorizationDeclared: false },
    });
    expect(missing.statusCode).toBe(400);

    const fan = await verifiedSession();
    const denied = await send({
      method: "POST",
      url: "/v1/me/participants",
      headers: authed(fan.token, fan.csrf),
      payload: { participantName: "Ana", adultDeclared: true, authorizationDeclared: true },
    });
    expect(denied.statusCode).toBe(403);

    const consent = await addParticipant(creator);
    const other = await readyCreator();
    const list = await send({
      method: "GET",
      url: "/v1/me/participants",
      headers: authed(other.token),
    });
    expect(list.json().participants).toEqual([]);
    const revoke = await send({
      method: "POST",
      url: `/v1/me/participants/${consent.id}/revoke`,
      headers: authed(other.token, other.csrf),
    });
    expect(revoke.statusCode).toBe(404);

    // Post do outro criador não liga autorização alheia.
    const foreign = await savePost(
      other,
      draft({ people: "WITH_PARTICIPANTS", participantIds: [consent.id] }),
    );
    expect(foreign.statusCode).toBe(400);
  });

  it("post com outras pessoas só publica com autorização; revogar tira do ar", async () => {
    const creator = await readyCreator();

    // Sem outras pessoas não aceita lista de autorizações.
    const mixed = await savePost(creator, draft({ participantIds: [crypto.randomUUID()] }));
    expect(mixed.statusCode).toBe(400);

    // Rascunho com outras pessoas e sem autorização salva, mas não publica.
    const created = await savePost(creator, draft({ people: "WITH_PARTICIPANTS" }));
    expect(created.statusCode).toBe(201);
    const post = created.json();
    expect(post).toMatchObject({ people: "WITH_PARTICIPANTS", participantIds: [] });
    const blocked = await publish(creator, post.id);
    expect(blocked.statusCode).toBe(409);

    const consent = await addParticipant(creator);
    const linked = await savePost(
      creator,
      draft({ people: "WITH_PARTICIPANTS", participantIds: [consent.id] }),
      post.id,
    );
    expect(linked.json().participantIds).toEqual([consent.id]);
    expect((await publish(creator, post.id)).statusCode).toBe(200);

    // A moderação vê quem foi declarado; a leitura pública, não.
    const report = await prisma.report.create({
      data: {
        protocol: `DEN-2026-${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`,
        targetType: "POST",
        creatorId: creator.creatorId,
        postId: post.id,
        category: "OTHER",
        priority: 3,
        description: "Teste de moderação",
      },
    });
    const queue = await listReportsForReview(prisma, "OPEN");
    expect(queue.reports.find((item) => item.id === report.id)?.postPeople).toEqual({
      people: "WITH_PARTICIPANTS",
      participants: [{ name: "Ana Souza", revoked: false }],
    });
    // A leitura pública não mostra quem foi autorizado.
    const publicPost = await send({ method: "GET", url: `/v1/posts/${post.id}` });
    expect(publicPost.statusCode).toBe(200);
    expect(JSON.stringify(publicPost.json())).not.toContain("Ana Souza");

    const revoked = await send({
      method: "POST",
      url: `/v1/me/participants/${consent.id}/revoke`,
      headers: authed(creator.token, creator.csrf),
    });
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json()).toMatchObject({ archivedPosts: 1, participant: { postCount: 1 } });
    expect(revoked.json().participant.revokedAt).not.toBeNull();
    const after = await prisma.post.findUniqueOrThrow({ where: { id: post.id } });
    expect(after.status).toBe("ARCHIVED");

    // Não volta ao ar com a autorização revogada, nem dá para ligá-la de novo.
    const unarchive = await send({
      method: "POST",
      url: `/v1/me/posts/${post.id}/unarchive`,
      headers: authed(creator.token, creator.csrf),
    });
    expect(unarchive.statusCode).toBe(409);
    const relink = await savePost(
      creator,
      draft({ people: "WITH_PARTICIPANTS", participantIds: [consent.id] }),
      post.id,
    );
    expect(relink.statusCode).toBe(400);

    const again = await send({
      method: "POST",
      url: `/v1/me/participants/${consent.id}/revoke`,
      headers: authed(creator.token, creator.csrf),
    });
    expect(again.statusCode).toBe(409);

    const audit = await prisma.auditLog.findMany({
      where: { resourceType: "ParticipantConsent", resourceId: consent.id },
      orderBy: { createdAt: "asc" },
    });
    expect(audit.map((row) => row.action)).toEqual(["participant.created", "participant.revoked"]);
    expect(JSON.stringify(audit)).not.toContain("Ana Souza");
  });

  it("o banco guarda a autorização como prova", async () => {
    const creator = await readyCreator();
    const consent = await addParticipant(creator, "Bia Lima");
    await expect(
      prisma.participantConsent.update({
        where: { id: consent.id },
        data: { participantName: "Outra pessoa" },
      }),
    ).rejects.toThrow();
    await expect(prisma.participantConsent.delete({ where: { id: consent.id } })).rejects.toThrow();
    await prisma.participantConsent.update({
      where: { id: consent.id },
      data: { revokedAt: new Date() },
    });
    await expect(
      prisma.participantConsent.update({ where: { id: consent.id }, data: { revokedAt: null } }),
    ).rejects.toThrow();
  });
});
