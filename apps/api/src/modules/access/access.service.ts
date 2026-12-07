/**
 * Lançamento controlado (PRODUCT_SPEC §21, Fase 6): com a flag `signup_invite_only` ligada,
 * só e-mails da lista de convidados criam conta. Ligar, desligar e mexer na lista é ação de
 * super administrador (`settings.manage`), sempre auditada. A auditoria guarda contagens e
 * motivos, não os e-mails.
 */
import {
  ACCESS_MESSAGES,
  type AddSignupInvitesResponse,
  type AdminAccessResponse,
  type SetInviteOnlyRequest,
  type SignupInvite,
} from "@pc/contracts";
import type { PrismaClient } from "@pc/db";
import type { Db, RequestMeta } from "../../shared/db.js";
import { ConflictError, NotFoundError, ValidationError } from "../../shared/errors.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { recordAudit } from "../audit/audit.service.js";

export const INVITE_ONLY_FLAG = "signup_invite_only";
const FLAG_DESCRIPTION =
  "Cadastro só para e-mails convidados (lançamento controlado, Fase 6). Ligado e desligado pela administração.";
const LIST_MAX = 1_000;

export async function isInviteOnly(db: Db): Promise<boolean> {
  const flag = await db.featureFlag.findUnique({ where: { key: INVITE_ONLY_FLAG } });
  return flag?.enabled ?? false;
}

/**
 * Barra o cadastro de quem não foi convidado. Roda antes de olhar se a conta existe, para a
 * resposta não revelar contas: e-mail fora da lista recebe a mesma recusa, tenha conta ou não.
 */
export async function assertSignupAllowed(db: Db, email: string): Promise<void> {
  if (!(await isInviteOnly(db))) return;
  const invite = await db.signupInvite.findUnique({
    where: { email },
    select: { revokedAt: true },
  });
  if (!invite || invite.revokedAt) {
    throw new ValidationError([
      { field: "body.email", message: ACCESS_MESSAGES.signupInviteRequired },
    ]);
  }
}

export async function getAdminAccess(db: Db): Promise<AdminAccessResponse> {
  const [inviteOnly, rows] = await Promise.all([
    isInviteOnly(db),
    db.signupInvite.findMany({
      orderBy: { createdAt: "desc" },
      take: LIST_MAX,
      include: { createdBy: { select: { displayName: true } } },
    }),
  ]);
  const accounts = await db.user.findMany({
    where: { email: { in: rows.map((row) => row.email) } },
    select: { email: true },
  });
  const created = new Set(accounts.map((account) => account.email));
  const invites: SignupInvite[] = rows.map((row) => ({
    id: row.id,
    email: row.email,
    note: row.note,
    invitedBy: row.createdBy.displayName,
    accountCreated: created.has(row.email),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  }));
  return { inviteOnly, invites };
}

export async function setInviteOnly(
  prisma: PrismaClient,
  auth: AuthContext,
  input: SetInviteOnlyRequest,
  meta: RequestMeta,
): Promise<AdminAccessResponse> {
  await prisma.$transaction(async (tx) => {
    const before = await isInviteOnly(tx);
    await tx.featureFlag.upsert({
      where: { key: INVITE_ONLY_FLAG },
      create: { key: INVITE_ONLY_FLAG, enabled: input.enabled, description: FLAG_DESCRIPTION },
      update: { enabled: input.enabled },
    });
    await recordAudit(
      tx,
      {
        action: "access.invite_only.updated",
        actorType: "ADMIN",
        actorUserId: auth.userId,
        resourceType: "FeatureFlag",
        resourceId: INVITE_ONLY_FLAG,
        before: { enabled: before },
        after: { enabled: input.enabled, reason: input.reason },
      },
      meta,
    );
  });
  return getAdminAccess(prisma);
}

export async function addSignupInvites(
  prisma: PrismaClient,
  auth: AuthContext,
  input: { emails: string[]; note: string | null },
  meta: RequestMeta,
): Promise<AddSignupInvitesResponse> {
  const emails = [...new Set(input.emails)];
  return prisma.$transaction(async (tx) => {
    const existing = await tx.signupInvite.findMany({ where: { email: { in: emails } } });
    const byEmail = new Map(existing.map((row) => [row.email, row]));
    const fresh = emails.filter((email) => !byEmail.has(email));
    const revoked = existing.filter((row) => row.revokedAt);
    if (fresh.length > 0) {
      await tx.signupInvite.createMany({
        data: fresh.map((email) => ({ email, note: input.note, createdById: auth.userId })),
        skipDuplicates: true,
      });
    }
    if (revoked.length > 0) {
      await tx.signupInvite.updateMany({
        where: { id: { in: revoked.map((row) => row.id) } },
        data: { revokedAt: null, note: input.note, createdById: auth.userId },
      });
    }
    const added = fresh.length + revoked.length;
    await recordAudit(
      tx,
      {
        action: "access.invites.added",
        actorType: "ADMIN",
        actorUserId: auth.userId,
        resourceType: "SignupInvite",
        after: { added, unchanged: emails.length - added },
      },
      meta,
    );
    return { added, unchanged: emails.length - added };
  });
}

export async function revokeSignupInvite(
  prisma: PrismaClient,
  auth: AuthContext,
  inviteId: string,
  meta: RequestMeta,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const invite = await tx.signupInvite.findUnique({ where: { id: inviteId } });
    if (!invite) throw new NotFoundError();
    if (invite.revokedAt) throw new ConflictError(ACCESS_MESSAGES.alreadyRevoked);
    await tx.signupInvite.update({ where: { id: invite.id }, data: { revokedAt: new Date() } });
    await recordAudit(
      tx,
      {
        action: "access.invite.revoked",
        actorType: "ADMIN",
        actorUserId: auth.userId,
        resourceType: "SignupInvite",
        resourceId: invite.id,
      },
      meta,
    );
  });
}
