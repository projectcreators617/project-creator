import type { Config } from "../../config/env.js";
import { addHours } from "../../shared/dates.js";
import type { Db, RequestMeta } from "../../shared/db.js";
import { generateToken, hashToken } from "../../shared/security/tokens.js";

/**
 * Sessões no servidor (PRODUCT_SPEC §6.2): o cookie leva só um token aleatório; o banco guarda
 * o hash. Expiração absoluta + por inatividade; rotação periódica do token com período de
 * tolerância curto para requisições simultâneas; logout revoga no servidor.
 */
export type SessionSettings = Pick<
  Config,
  "SESSION_ABSOLUTE_TTL_HOURS" | "SESSION_IDLE_TTL_HOURS" | "SESSION_ROTATION_HOURS"
>;

/** Token antigo continua aceito por este tempo após a rotação. */
export const ROTATION_GRACE_MS = 2 * 60_000;
/** lastSeenAt só é atualizado se estiver mais velho que isso (evita escrita a cada requisição). */
const LAST_SEEN_RESOLUTION_MS = 5 * 60_000;

const ACCOUNT_ACTIVE = "ACTIVE";

export interface ResolvedSession {
  sessionId: string;
  userId: string;
  expiresAt: Date;
  user: {
    id: string;
    email: string;
    displayName: string;
    role: "USER" | "CREATOR" | "ADMIN" | "SUPER_ADMIN";
    /** Papéis administrativos (§4.4); vazio fora de ADMIN. */
    adminRoles: ("SUPPORT" | "MODERATOR" | "FINANCE")[];
    emailVerifiedAt: Date | null;
    twoFactorEnabled: boolean;
  };
  /** Novo token, quando a sessão foi rotacionada nesta requisição (o cookie deve ser trocado). */
  rotatedToken: string | null;
}

export async function createSession(
  db: Db,
  userId: string,
  settings: SessionSettings,
  meta: RequestMeta,
  now = new Date(),
): Promise<{ sessionId: string; token: string; expiresAt: Date }> {
  const token = generateToken();
  const expiresAt = addHours(now, settings.SESSION_ABSOLUTE_TTL_HOURS);
  const session = await db.session.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt,
      createdAt: now,
      lastSeenAt: now,
      tokenRotatedAt: now,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    },
  });
  return { sessionId: session.id, token, expiresAt };
}

export async function resolveSession(
  db: Db,
  token: string,
  settings: SessionSettings,
  now = new Date(),
): Promise<ResolvedSession | null> {
  const hash = hashToken(token);
  const session = await db.session.findFirst({
    where: {
      OR: [
        { tokenHash: hash },
        {
          previousTokenHash: hash,
          tokenRotatedAt: { gt: new Date(now.getTime() - ROTATION_GRACE_MS) },
        },
      ],
    },
    include: { user: { include: { twoFactorSecret: { select: { confirmedAt: true } } } } },
  });
  if (!session) return null;

  const idleLimit = addHours(session.lastSeenAt, settings.SESSION_IDLE_TTL_HOURS);
  if (
    session.revokedAt !== null ||
    session.expiresAt <= now ||
    idleLimit <= now ||
    session.user.deletedAt !== null ||
    session.user.status !== ACCOUNT_ACTIVE
  ) {
    return null;
  }

  let rotatedToken: string | null = null;
  const usedCurrentToken = session.tokenHash === hash;
  const needsRotation =
    usedCurrentToken && addHours(session.tokenRotatedAt, settings.SESSION_ROTATION_HOURS) <= now;
  const needsTouch = now.getTime() - session.lastSeenAt.getTime() > LAST_SEEN_RESOLUTION_MS;

  if (needsRotation) {
    rotatedToken = generateToken();
    // Condição no WHERE: se outra requisição já rotacionou, esta não sobrescreve.
    const updated = await db.session.updateMany({
      where: { id: session.id, tokenHash: hash },
      data: {
        tokenHash: hashToken(rotatedToken),
        previousTokenHash: hash,
        tokenRotatedAt: now,
        lastSeenAt: now,
      },
    });
    if (updated.count === 0) rotatedToken = null;
  } else if (needsTouch) {
    await db.session.update({ where: { id: session.id }, data: { lastSeenAt: now } });
  }

  return {
    sessionId: session.id,
    userId: session.userId,
    expiresAt: session.expiresAt,
    user: {
      id: session.user.id,
      email: session.user.email,
      displayName: session.user.displayName,
      role: session.user.role,
      adminRoles: session.user.adminRoles,
      emailVerifiedAt: session.user.emailVerifiedAt,
      twoFactorEnabled: Boolean(session.user.twoFactorSecret?.confirmedAt),
    },
    rotatedToken,
  };
}

export async function revokeSession(db: Db, sessionId: string, reason: string, now = new Date()) {
  await db.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: now, revokedReason: reason },
  });
}

/** Revoga a sessão do usuário. Devolve false se o id não existir ou não for dele (IDOR). */
export async function revokeOwnSession(
  db: Db,
  userId: string,
  sessionId: string,
  reason: string,
  now = new Date(),
): Promise<boolean> {
  const result = await db.session.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: { revokedAt: now, revokedReason: reason },
  });
  return result.count > 0;
}

export async function revokeOtherSessions(
  db: Db,
  userId: string,
  keepSessionId: string | null,
  reason: string,
  now = new Date(),
): Promise<number> {
  const result = await db.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
    },
    data: { revokedAt: now, revokedReason: reason },
  });
  return result.count;
}

export async function listActiveSessions(
  db: Db,
  userId: string,
  settings: SessionSettings,
  now = new Date(),
) {
  const idleCutoff = addHours(now, -settings.SESSION_IDLE_TTL_HOURS);
  return db.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: now }, lastSeenAt: { gt: idleCutoff } },
    orderBy: { lastSeenAt: "desc" },
    select: { id: true, createdAt: true, lastSeenAt: true, userAgent: true },
  });
}
