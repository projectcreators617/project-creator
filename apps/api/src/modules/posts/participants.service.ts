/**
 * Autorizações de quem aparece no conteúdo (PRODUCT_SPEC §15.1). O criador registra cada pessoa
 * identificável com a declaração de maioridade e de autorização de imagem; o banco guarda a
 * autorização como prova (não apaga, só revoga). Revogar tira do ar os posts ligados.
 * Só o próprio criador vê os nomes: nada disso aparece na leitura pública do post.
 */
import {
  PARTICIPANT_MESSAGES,
  type CreateParticipantRequest,
  type Participant,
} from "@pc/contracts";
import type { Prisma, PrismaClient } from "@pc/db";
import type { Db, RequestMeta } from "../../shared/db.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { recordAudit } from "../audit/audit.service.js";
import { requireCreator } from "./posts.service.js";

const participantInclude = {
  _count: { select: { posts: { where: { post: { deletedAt: null } } } } },
} satisfies Prisma.ParticipantConsentInclude;

type ParticipantRow = Prisma.ParticipantConsentGetPayload<{ include: typeof participantInclude }>;

function toParticipant(row: ParticipantRow): Participant {
  return {
    id: row.id,
    participantName: row.participantName,
    adultDeclaredAt: row.adultDeclaredAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    postCount: row._count.posts,
    createdAt: row.createdAt.toISOString(),
  };
}

async function audit(
  tx: Db,
  auth: AuthContext,
  action: string,
  consentId: string,
  meta: RequestMeta,
  after?: Prisma.InputJsonObject,
) {
  // Sem o nome da pessoa na auditoria: só o id da autorização.
  await recordAudit(
    tx,
    {
      action,
      actorType: "USER",
      actorUserId: auth.userId,
      resourceType: "ParticipantConsent",
      resourceId: consentId,
      ...(after ? { after } : {}),
    },
    meta,
  );
}

export async function listParticipants(db: Db, auth: AuthContext): Promise<Participant[]> {
  const creator = await requireCreator(db, auth.userId);
  const rows = await db.participantConsent.findMany({
    where: { creatorId: creator.id },
    include: participantInclude,
    orderBy: [{ revokedAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }],
    take: 500,
  });
  return rows.map(toParticipant);
}

export async function createParticipant(
  prisma: PrismaClient,
  auth: AuthContext,
  input: CreateParticipantRequest,
  meta: RequestMeta,
): Promise<Participant> {
  return prisma.$transaction(async (tx) => {
    const creator = await requireCreator(tx, auth.userId);
    const row = await tx.participantConsent.create({
      data: {
        creatorId: creator.id,
        participantName: input.participantName,
        adultDeclaredAt: new Date(),
      },
      include: participantInclude,
    });
    await audit(tx, auth, "participant.created", row.id, meta);
    return toParticipant(row);
  });
}

/**
 * Revoga a autorização: posts publicados ligados a ela vão para o arquivo e os agendados
 * voltam a rascunho. Só voltam ao ar sem essa pessoa (a publicação confere de novo).
 */
export async function revokeParticipant(
  prisma: PrismaClient,
  auth: AuthContext,
  consentId: string,
  meta: RequestMeta,
): Promise<{ participant: Participant; archivedPosts: number }> {
  return prisma.$transaction(async (tx) => {
    const creator = await requireCreator(tx, auth.userId);
    const current = await tx.participantConsent.findUnique({ where: { id: consentId } });
    // De outro criador responde 404: não revela que existe.
    if (!current || current.creatorId !== creator.id) throw new NotFoundError();
    if (current.revokedAt) throw new ConflictError(PARTICIPANT_MESSAGES.alreadyRevoked);

    const now = new Date();
    const linked = { participants: { some: { consentId } }, deletedAt: null };
    const archived = await tx.post.updateMany({
      where: { ...linked, status: "PUBLISHED" },
      data: { status: "ARCHIVED" },
    });
    const unscheduled = await tx.post.updateMany({
      where: { ...linked, status: "SCHEDULED" },
      data: { status: "DRAFT", scheduledAt: null },
    });
    const row = await tx.participantConsent.update({
      where: { id: consentId },
      data: { revokedAt: now },
      include: participantInclude,
    });
    const archivedPosts = archived.count + unscheduled.count;
    await audit(tx, auth, "participant.revoked", consentId, meta, {
      archivedPosts: archived.count,
      unscheduledPosts: unscheduled.count,
    });
    return { participant: toParticipant(row), archivedPosts };
  });
}
