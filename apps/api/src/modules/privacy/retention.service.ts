/**
 * Limpeza diária de dados que já não servem para nada (§14, minimização): sessões encerradas
 * ou vencidas, links de uso único vencidos ou usados, contadores de bloqueio antigos e chaves
 * de idempotência vencidas. Prazos curtos e fixos, documentados em docs/PRIVACY.md.
 */
import type { PrismaClient } from "@pc/db";

const DAY_MS = 86_400_000;

/** Sessões encerradas ou vencidas ficam visíveis no histórico por este tempo. */
export const SESSION_RETENTION_DAYS = 30;
/** Links de uso único (confirmação, redefinição, troca de e-mail) depois de usados ou vencidos. */
export const TOKEN_RETENTION_DAYS = 7;
/** Contadores de bloqueio sem atividade (o maior reinício automático é de 24 horas). */
export const THROTTLE_RETENTION_DAYS = 2;

export interface RetentionResult {
  sessions: number;
  tokens: number;
  throttles: number;
  idempotencyKeys: number;
}

export async function runDataRetention(
  prisma: PrismaClient,
  now = new Date(),
): Promise<RetentionResult> {
  const before = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const sessionCutoff = before(SESSION_RETENTION_DAYS);
  const tokenCutoff = before(TOKEN_RETENTION_DAYS);
  const tokenWhere = {
    OR: [{ expiresAt: { lt: tokenCutoff } }, { usedAt: { lt: tokenCutoff } }],
  };

  const sessions = await prisma.session.deleteMany({
    where: { OR: [{ expiresAt: { lt: sessionCutoff } }, { revokedAt: { lt: sessionCutoff } }] },
  });
  const [verify, reset, change] = await Promise.all([
    prisma.emailVerificationToken.deleteMany({ where: tokenWhere }),
    prisma.passwordResetToken.deleteMany({ where: tokenWhere }),
    prisma.emailChangeToken.deleteMany({ where: tokenWhere }),
  ]);
  const throttles = await prisma.authThrottle.deleteMany({
    where: {
      updatedAt: { lt: before(THROTTLE_RETENTION_DAYS) },
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
  });
  const idempotencyKeys = await prisma.idempotencyKey.deleteMany({
    where: { expiresAt: { lt: now } },
  });
  return {
    sessions: sessions.count,
    tokens: verify.count + reset.count + change.count,
    throttles: throttles.count,
    idempotencyKeys: idempotencyKeys.count,
  };
}
