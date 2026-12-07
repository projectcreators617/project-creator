import type {
  ChangeEmailRequest,
  ChangePasswordRequest,
  ResetPasswordRequest,
} from "@pc/contracts";
import { AUTH_MESSAGES, MIN_AGE_YEARS, ageOn, type UpdateProfileRequest } from "@pc/contracts";
import type { User } from "@pc/db";
import {
  emailChangeConfirmMessage,
  emailChangedMessage,
  emailChangeRequestedMessage,
  maskEmail,
  passwordChangedMessage,
  passwordResetMessage,
} from "../../emails/templates.js";
import { enqueueEmail } from "../../jobs/email.job.js";
import { addHours, formatDateTimeSaoPaulo, todayInSaoPaulo } from "../../shared/dates.js";
import type { Db, RequestMeta } from "../../shared/db.js";
import { InvalidTokenError, UnauthorizedError, ValidationError } from "../../shared/errors.js";
import { hashPassword, verifyPassword } from "../../shared/security/password.js";
import { generateToken, hashToken } from "../../shared/security/tokens.js";
import { recordAudit } from "../audit/audit.service.js";
import { findActiveUserByEmail, findActiveUserById } from "../users/users.repository.js";
import { isUniqueViolation, type AuthDeps } from "./auth.service.js";
import { checkPassword, PASSWORD_POLICY_MESSAGES } from "./password-policy/password-policy.js";
import { revokeOtherSessions } from "./session.service.js";
import {
  allowEmailTo,
  assertNotLocked,
  registerFailure,
  THROTTLE,
} from "./throttle/throttle.service.js";

/**
 * Recuperação e troca de senha, troca de e-mail (PRODUCT_SPEC §6.2):
 * tokens de uso único guardados como hash, validade curta, respostas que não revelam contas,
 * troca de senha encerra as outras sessões e toda alteração gera alerta por e-mail.
 */

export const ACCOUNT_MESSAGES = {
  currentPasswordIncorrect: "A senha atual está incorreta.",
  sameEmail: "Este já é o e-mail da sua conta.",
  samePassword: "A nova senha precisa ser diferente da atual.",
  birthDateLocked:
    "Sua identidade já foi verificada: para corrigir a data de nascimento, fale com o suporte.",
} as const;

function webUrl(deps: AuthDeps, path: string, token?: string): string {
  const url = new URL(path, deps.config.APP_WEB_URL);
  // Token no fragmento (#): não vai para logs de servidor nem para o cabeçalho Referer.
  if (token) url.hash = `token=${token}`;
  return url.toString();
}

function assertStrongPassword(field: string, password: string, user: User): void {
  const problem = checkPassword(password, { email: user.email, displayName: user.displayName });
  if (problem) throw new ValidationError([{ field, message: PASSWORD_POLICY_MESSAGES[problem] }]);
}

/**
 * Confere a senha atual em ações sensíveis. Erros contam no mesmo bloqueio do login:
 * uma sessão roubada não serve para descobrir a senha por tentativa.
 */
export async function assertCurrentPassword(
  deps: AuthDeps,
  user: User,
  password: string,
  meta: RequestMeta,
): Promise<void> {
  await assertNotLocked(deps, THROTTLE.loginAccount, user.email);
  if (!(await verifyPassword(user.passwordHash, password))) {
    await registerFailure(deps, THROTTLE.loginAccount, user.email, meta);
    throw new ValidationError([
      { field: "body.currentPassword", message: ACCOUNT_MESSAGES.currentPasswordIncorrect },
    ]);
  }
}

async function setPassword(
  deps: AuthDeps,
  tx: Db,
  user: User,
  newPassword: string,
  now: Date,
): Promise<void> {
  await tx.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(newPassword), passwordChangedAt: now },
  });
  await enqueueEmail(
    deps,
    passwordChangedMessage({
      to: user.email,
      displayName: user.displayName,
      when: formatDateTimeSaoPaulo(now),
      resetUrl: webUrl(deps, "/esqueci-a-senha"),
    }),
    { tx },
  );
}

/** "Esqueci a senha": resposta sempre igual; só contas ativas recebem o link. */
export async function requestPasswordReset(
  deps: AuthDeps,
  email: string,
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  const user = await findActiveUserByEmail(deps.prisma, email);
  if (!user || user.status !== "ACTIVE") return;
  if (!(await allowEmailTo(deps, THROTTLE.passwordResetEmail, user.email, meta, now))) return;
  await deps.prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: now },
    });
    const token = generateToken();
    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(now.getTime() + deps.config.PASSWORD_RESET_TTL_MINUTES * 60_000),
      },
    });
    await enqueueEmail(
      deps,
      passwordResetMessage({
        to: user.email,
        displayName: user.displayName,
        url: webUrl(deps, "/redefinir-senha", token),
        ttlMinutes: deps.config.PASSWORD_RESET_TTL_MINUTES,
      }),
      { tx },
    );
    await recordAudit(
      tx,
      {
        action: "auth.password.reset_requested",
        actorType: "USER",
        actorUserId: user.id,
        resourceType: "User",
        resourceId: user.id,
      },
      meta,
    );
  });
}

/** Nova senha pelo link. Encerra TODAS as sessões (quem tinha a senha antiga perde o acesso). */
export async function resetPassword(
  deps: AuthDeps,
  input: ResetPasswordRequest,
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  const record = await deps.prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(input.token) },
    include: { user: true },
  });
  if (
    !record ||
    record.usedAt ||
    record.expiresAt <= now ||
    record.user.deletedAt ||
    record.user.status !== "ACTIVE"
  ) {
    throw new InvalidTokenError();
  }
  const user = record.user;
  // Validação antes de consumir o token: senha fraca não gasta o link.
  assertStrongPassword("body.password", input.password, user);

  await deps.prisma.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: now },
    });
    if (claimed.count === 0) throw new InvalidTokenError();
    await tx.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: now },
    });
    await setPassword(deps, tx, user, input.password, now);
    // O link chegou ao e-mail da conta: isso também comprova o endereço.
    if (!user.emailVerifiedAt) {
      await tx.user.update({ where: { id: user.id }, data: { emailVerifiedAt: now } });
    }
    const revoked = await revokeOtherSessions(tx, user.id, null, "password_reset", now);
    await recordAudit(
      tx,
      {
        action: "auth.password.reset",
        actorType: "USER",
        actorUserId: user.id,
        resourceType: "User",
        resourceId: user.id,
        after: { sessionsRevoked: revoked },
      },
      meta,
    );
  });
}

/** Troca de senha logado: exige a senha atual e encerra as OUTRAS sessões. */
export async function changePassword(
  deps: AuthDeps,
  auth: { userId: string; sessionId: string },
  input: ChangePasswordRequest,
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  const user = await findActiveUserById(deps.prisma, auth.userId);
  if (!user) throw new UnauthorizedError();
  await assertCurrentPassword(deps, user, input.currentPassword, meta);
  if (input.newPassword === input.currentPassword) {
    throw new ValidationError([
      { field: "body.newPassword", message: ACCOUNT_MESSAGES.samePassword },
    ]);
  }
  assertStrongPassword("body.newPassword", input.newPassword, user);

  await deps.prisma.$transaction(async (tx) => {
    await setPassword(deps, tx, user, input.newPassword, now);
    await tx.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: now },
    });
    const revoked = await revokeOtherSessions(tx, user.id, auth.sessionId, "password_changed", now);
    await recordAudit(
      tx,
      {
        action: "auth.password.changed",
        actorType: "USER",
        actorUserId: user.id,
        resourceType: "User",
        resourceId: user.id,
        after: { sessionsRevoked: revoked },
      },
      meta,
    );
  });
}

/**
 * Pedido de troca de e-mail: exige a senha atual. O novo endereço só passa a valer depois de
 * confirmado. Se o novo e-mail já tiver conta, a resposta é a mesma e nada é enviado a ele.
 */
export async function requestEmailChange(
  deps: AuthDeps,
  auth: { userId: string },
  input: ChangeEmailRequest,
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  const user = await findActiveUserById(deps.prisma, auth.userId);
  if (!user) throw new UnauthorizedError();
  await assertCurrentPassword(deps, user, input.currentPassword, meta);
  if (input.newEmail === user.email) {
    throw new ValidationError([{ field: "body.newEmail", message: ACCOUNT_MESSAGES.sameEmail }]);
  }
  const taken = await deps.prisma.user.findUnique({ where: { email: input.newEmail } });

  await deps.prisma.$transaction(async (tx) => {
    await tx.emailChangeToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: now },
    });
    if (!taken) {
      const token = generateToken();
      await tx.emailChangeToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(token),
          newEmail: input.newEmail,
          expiresAt: addHours(now, deps.config.EMAIL_CHANGE_TTL_HOURS),
        },
      });
      await enqueueEmail(
        deps,
        emailChangeConfirmMessage({
          to: input.newEmail,
          displayName: user.displayName,
          url: webUrl(deps, "/confirmar-novo-email", token),
          ttlHours: deps.config.EMAIL_CHANGE_TTL_HOURS,
        }),
        { tx },
      );
    }
    // O endereço atual sempre é avisado do pedido.
    await enqueueEmail(
      deps,
      emailChangeRequestedMessage({
        to: user.email,
        displayName: user.displayName,
        newEmailMasked: maskEmail(input.newEmail),
        resetUrl: webUrl(deps, "/esqueci-a-senha"),
      }),
      { tx },
    );
    await recordAudit(
      tx,
      {
        action: "auth.email.change_requested",
        actorType: "USER",
        actorUserId: user.id,
        resourceType: "User",
        resourceId: user.id,
        after: { newEmailMasked: maskEmail(input.newEmail), alreadyTaken: Boolean(taken) },
      },
      meta,
    );
  });
}

/** Confirma o novo e-mail pelo link enviado a ele; o endereço antigo recebe o aviso. */
export async function confirmEmailChange(
  deps: AuthDeps,
  token: string,
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  try {
    await confirmEmailChangeTx(deps, token, meta, now);
  } catch (error) {
    // Outra conta passou a usar o endereço no mesmo instante (unicidade no banco).
    if (isUniqueViolation(error)) throw new InvalidTokenError();
    throw error;
  }
}

async function confirmEmailChangeTx(
  deps: AuthDeps,
  token: string,
  meta: RequestMeta,
  now: Date,
): Promise<void> {
  await deps.prisma.$transaction(async (tx) => {
    const record = await tx.emailChangeToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    if (
      !record ||
      record.usedAt ||
      record.expiresAt <= now ||
      record.user.deletedAt ||
      record.user.status !== "ACTIVE"
    ) {
      throw new InvalidTokenError();
    }
    const claimed = await tx.emailChangeToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: now },
    });
    if (claimed.count === 0) throw new InvalidTokenError();
    // Alguém criou conta com o endereço depois do pedido: o link deixa de valer.
    if (await findActiveUserByEmail(tx, record.newEmail)) throw new InvalidTokenError();

    const oldEmail = record.user.email;
    await tx.user.update({
      where: { id: record.userId },
      data: { email: record.newEmail, emailVerifiedAt: now },
    });
    // Links pendentes (verificação, redefinição) foram enviados ao endereço antigo.
    await tx.emailVerificationToken.updateMany({
      where: { userId: record.userId, usedAt: null },
      data: { usedAt: now },
    });
    await tx.passwordResetToken.updateMany({
      where: { userId: record.userId, usedAt: null },
      data: { usedAt: now },
    });
    await enqueueEmail(
      deps,
      emailChangedMessage({
        to: oldEmail,
        displayName: record.user.displayName,
        newEmailMasked: maskEmail(record.newEmail),
        when: formatDateTimeSaoPaulo(now),
      }),
      { tx },
    );
    await recordAudit(
      tx,
      {
        action: "auth.email.changed",
        actorType: "USER",
        actorUserId: record.userId,
        resourceType: "User",
        resourceId: record.userId,
        after: { oldEmailMasked: maskEmail(oldEmail), newEmailMasked: maskEmail(record.newEmail) },
      },
      meta,
    );
  });
}

/**
 * Correção de nome e data de nascimento pelo titular (§14), com a senha atual. A data continua
 * exigindo 18 anos ou mais; criador com identidade verificada corrige a data pelo suporte
 * (ela precisa bater com a verificação). A auditoria guarda só quais campos mudaram.
 */
export async function updateProfile(
  deps: AuthDeps,
  auth: { userId: string },
  input: UpdateProfileRequest,
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  const user = await findActiveUserById(deps.prisma, auth.userId);
  if (!user) throw new UnauthorizedError();
  await assertCurrentPassword(deps, user, input.currentPassword, meta);
  const data: { displayName?: string; birthDate?: Date } = {};
  if (input.displayName !== undefined && input.displayName !== user.displayName) {
    data.displayName = input.displayName;
  }
  if (input.birthDate !== undefined) {
    if (ageOn(input.birthDate, todayInSaoPaulo(now)) < MIN_AGE_YEARS) {
      throw new ValidationError([{ field: "body.birthDate", message: AUTH_MESSAGES.underage }]);
    }
    const birthDate = new Date(`${input.birthDate}T00:00:00Z`);
    if (birthDate.getTime() !== user.birthDate.getTime()) {
      const verified = await deps.prisma.creatorProfile.findFirst({
        where: { userId: user.id, kycApprovedAt: { not: null } },
        select: { id: true },
      });
      if (verified) {
        throw new ValidationError([
          { field: "body.birthDate", message: ACCOUNT_MESSAGES.birthDateLocked },
        ]);
      }
      data.birthDate = birthDate;
    }
  }
  const fields = Object.keys(data);
  if (fields.length === 0) return;
  await deps.prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data });
    await recordAudit(
      tx,
      {
        action: "account.profile.updated",
        actorType: "USER",
        actorUserId: user.id,
        resourceType: "User",
        resourceId: user.id,
        after: { fields },
      },
      meta,
    );
  });
}
