/**
 * Exclusão da conta pelo titular (PRODUCT_SPEC §14, D72 provisória).
 *
 * - Dados pessoais anonimizados; a linha do usuário fica (registros financeiros e auditoria
 *   apontam para ela e são mantidos pelo prazo legal).
 * - Conteúdo do criador excluído; mídia em quarentena (evidência de violação grave, §15) fica.
 * - Assinaturas do titular deixam de renovar; assinantes do criador mantêm o acesso até o fim
 *   do período pago (mesma regra do criador suspenso, D53).
 * - Recusada enquanto houver dinheiro do criador a receber ou repasse em andamento, e para
 *   administradores (precisam sair da equipe antes).
 */
import { randomBytes } from "node:crypto";
import type { MediaAsset } from "@pc/db";
import { BRAND } from "@pc/contracts";
import { accountDeletedMessage } from "../../emails/templates.js";
import { enqueueEmail } from "../../jobs/email.job.js";
import type { PaymentProvider } from "../../providers/payments/index.js";
import type { StorageProvider } from "../../providers/storage/index.js";
import type { RequestMeta } from "../../shared/db.js";
import { ConflictError, ValidationError } from "../../shared/errors.js";
import { hashPassword } from "../../shared/security/password.js";
import { assertCurrentPassword } from "../auth/account.service.js";
import type { AuthDeps } from "../auth/auth.service.js";
import {
  ADMIN_ROLES,
  assertSecondFactor,
  hasTwoFactor,
} from "../auth/two-factor/two-factor.service.js";
import { recordAudit } from "../audit/audit.service.js";
import { creatorLedgerBalances } from "../ledger/ledger.service.js";
import { discardMedia, removeFiles } from "../posts/posts.service.js";
import { transitionSubscription } from "../subscriptions/subscription-transitions.js";
import {
  cancelPendingRenewals,
  endCreatorSubscriptions,
} from "../subscriptions/subscriptions.service.js";

export type AccountDeletionDeps = AuthDeps & {
  storage: StorageProvider;
  provider: PaymentProvider;
};

/** Palavra que a pessoa digita para confirmar: evita exclusão por engano. */
export const DELETE_CONFIRMATION = "EXCLUIR";

export const ACCOUNT_DELETION_MESSAGES = {
  staff:
    "Contas da equipe administrativa não podem ser excluídas por aqui. Peça a um super administrador para tirar seu acesso primeiro.",
  balance:
    "Você ainda tem dinheiro a receber como criador. Peça o repasse do saldo disponível e espere o saldo pendente ser liberado antes de excluir a conta.",
  payout: "Há um repasse em andamento. Espere ele terminar antes de excluir a conta.",
  confirmation: `Digite ${DELETE_CONFIRMATION} para confirmar.`,
  codeRequired: "Informe o código da verificação em duas etapas.",
} as const;

const OPEN_PAYOUT = ["REQUESTED", "APPROVED", "PROCESSING"] as const;
const REASON = "Conta excluída pelo titular";
const REAPPLY_REASON = "Exclusão reaplicada depois de restaurar um backup";

export async function deleteOwnAccount(
  deps: AccountDeletionDeps,
  userId: string,
  input: { currentPassword: string; confirmation: string; code?: string | undefined },
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  const { prisma } = deps;
  if (input.confirmation.trim() !== DELETE_CONFIRMATION) {
    throw new ValidationError([
      { field: "body.confirmation", message: ACCOUNT_DELETION_MESSAGES.confirmation },
    ]);
  }
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: { creatorProfile: true },
  });
  if (ADMIN_ROLES.has(user.role)) throw new ConflictError(ACCOUNT_DELETION_MESSAGES.staff);
  await assertCurrentPassword(deps, user, input.currentPassword, meta);
  if (await hasTwoFactor(prisma, user.id)) {
    if (!input.code) {
      throw new ValidationError([
        { field: "body.code", message: ACCOUNT_DELETION_MESSAGES.codeRequired },
      ]);
    }
    await assertSecondFactor(deps, user.id, input.code, meta, now);
  }

  const creator = user.creatorProfile;
  if (creator) {
    const balances = await creatorLedgerBalances(prisma, creator.id);
    if (balances.pendingCents > 0 || balances.availableCents > 0) {
      throw new ConflictError(ACCOUNT_DELETION_MESSAGES.balance);
    }
    const openPayout = await prisma.payout.count({
      where: { creatorId: creator.id, status: { in: [...OPEN_PAYOUT] } },
    });
    if (openPayout > 0) throw new ConflictError(ACCOUNT_DELETION_MESSAGES.payout);
  }

  await anonymizeAccount(deps, user.id, { now, meta, actor: "USER" });
}

export interface AnonymizeOptions {
  now: Date;
  meta: RequestMeta;
  /** USER: o titular pediu agora. SYSTEM: reaplicação depois de restaurar um backup. */
  actor: "USER" | "SYSTEM";
}

/**
 * Anonimiza a conta e encerra o que depende dela. Sem conferências de senha, saldo ou repasse:
 * quem chama decide (o titular pelo painel, ou a reaplicação de uma exclusão já feita).
 */
export async function anonymizeAccount(
  deps: AccountDeletionDeps,
  userId: string,
  options: AnonymizeOptions,
): Promise<void> {
  const { prisma } = deps;
  const { now, meta } = options;
  const reason = options.actor === "USER" ? REASON : REAPPLY_REASON;
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: { creatorProfile: true },
  });
  const creator = user.creatorProfile;

  // Assinaturas: as do titular deixam de renovar; as dos assinantes do criador terminam no fim
  // do período pago. Fora da transação principal: cada uma conversa com o provedor.
  const own = await prisma.subscription.findMany({
    where: { subscriberUserId: user.id, status: { in: ["ACTIVE", "PAST_DUE"] } },
    select: { id: true, status: true },
  });
  for (const subscription of own) {
    if (subscription.status === "ACTIVE") {
      await prisma.$transaction((tx) =>
        transitionSubscription(tx, {
          subscriptionId: subscription.id,
          event: "USER_CANCELED",
          reason,
          source: options.actor === "USER" ? "USER" : "SYSTEM",
          actorUserId: options.actor === "USER" ? user.id : null,
          occurredAt: now,
        }),
      );
    }
    await cancelPendingRenewals(deps, subscription.id);
  }
  if (creator) await endCreatorSubscriptions(deps, creator.id, user.id, reason, now);

  const exports = await prisma.dataExport.findMany({
    where: { userId: user.id, OR: [{ jsonKey: { not: null } }, { textKey: { not: null } }] },
  });
  const unusablePassword = await hashPassword(randomBytes(32).toString("base64url"));
  const oldEmail = user.email;
  const oldName = user.displayName;

  const discarded: MediaAsset[] = await prisma.$transaction(async (tx) => {
    let media: MediaAsset[] = [];
    if (creator) {
      // Posts retirados pela moderação ficam como evidência (§15); os demais saem.
      const posts = await tx.post.findMany({
        where: { creatorId: creator.id, deletedAt: null, status: { not: "REMOVED_BY_MODERATION" } },
        include: { media: { include: { media: true, poster: true } }, previewImage: true },
      });
      for (const post of posts) {
        media.push(...post.media.flatMap(({ media: m, poster }) => (poster ? [m, poster] : [m])));
        if (post.previewImage) media.push(post.previewImage);
      }
      await tx.post.updateMany({
        where: { id: { in: posts.map((post) => post.id) } },
        data: { deletedAt: now },
      });
      const profileMedia = await tx.mediaAsset.findMany({
        where: { id: { in: [creator.avatarId, creator.coverId].filter((id) => id !== null) } },
      });
      media.push(...profileMedia);
      media = await discardMedia(tx, media);
      await tx.plan.updateMany({
        where: { creatorId: creator.id, status: "ACTIVE" },
        data: { status: "INACTIVE" },
      });
      // O @ continua reservado: ninguém assume o endereço de quem saiu.
      await tx.creatorProfile.update({
        where: { id: creator.id },
        data: {
          status: "CLOSED",
          publicName: "Perfil removido",
          bio: null,
          links: [],
          avatarId: null,
          coverId: null,
        },
      });
      await tx.favorite.deleteMany({ where: { creatorId: creator.id } });
    }

    // Aviso para o endereço antigo, enviado só se a exclusão for gravada (e uma vez só: a
    // reaplicação depois de restaurar um backup não avisa de novo).
    if (options.actor === "USER") {
      await enqueueEmail(
        deps,
        accountDeletedMessage({ to: oldEmail, displayName: oldName, brandName: BRAND.name }),
        { tx },
      );
    }

    await tx.session.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now, revokedReason: "account_deleted" },
    });
    await tx.session.updateMany({
      where: { userId: user.id },
      data: { ipAddress: null, userAgent: null },
    });
    await tx.emailVerificationToken.deleteMany({ where: { userId: user.id } });
    await tx.passwordResetToken.deleteMany({ where: { userId: user.id } });
    await tx.emailChangeToken.deleteMany({ where: { userId: user.id } });
    await tx.recoveryCode.deleteMany({ where: { userId: user.id } });
    await tx.twoFactorSecret.deleteMany({ where: { userId: user.id } });
    await tx.favorite.deleteMany({ where: { userId: user.id } });
    await tx.notification.deleteMany({ where: { userId: user.id } });
    await tx.dataExport.updateMany({
      where: { userId: user.id, status: { in: ["PENDING", "READY"] } },
      data: { status: "EXPIRED", jsonKey: null, textKey: null },
    });
    await tx.user.update({
      where: { id: user.id },
      data: {
        email: `excluida-${user.id}@anonimo.invalid`,
        displayName: "Conta excluída",
        passwordHash: unusablePassword,
        birthDate: new Date("1900-01-01T00:00:00Z"),
        deletedAt: now,
      },
    });
    await recordAudit(
      tx,
      {
        action:
          options.actor === "USER"
            ? "privacy.account.deleted"
            : "privacy.account.deletion_reapplied",
        actorType: options.actor,
        actorUserId: options.actor === "USER" ? user.id : null,
        resourceType: "User",
        resourceId: user.id,
        after: { creator: Boolean(creator) },
      },
      meta,
    );
    return media;
  });

  await removeFiles(deps.storage, discarded);
  for (const row of exports) {
    if (row.jsonKey) await deps.storage.delete("PRIVATE", row.jsonKey);
    if (row.textKey) await deps.storage.delete("PRIVATE", row.textKey);
  }
}
