import { BRAND } from "@pc/contracts";
import { totpSecretContext } from "../../../shared/security/reencrypt.js";
import type { User } from "@pc/db";
import { z } from "zod";
import { securityNoticeMessage } from "../../../emails/templates.js";
import { enqueueEmail } from "../../../jobs/email.job.js";
import { formatDateTimeSaoPaulo } from "../../../shared/dates.js";
import type { Db, RequestMeta } from "../../../shared/db.js";
import {
  ConflictError,
  ForbiddenError,
  InvalidTwoFactorCodeError,
  UnauthorizedError,
  ValidationError,
} from "../../../shared/errors.js";
import { DecryptionError } from "../../../shared/security/encryption.js";
import { recordAudit } from "../../audit/audit.service.js";
import { findActiveUserById } from "../../users/users.repository.js";
import { assertCurrentPassword } from "../account.service.js";
import { revokeOtherSessions } from "../session.service.js";
import {
  assertNotLocked,
  clearFailures,
  registerFailure,
  THROTTLE,
} from "../throttle/throttle.service.js";
import { establishSession, type AuthDeps, type LoginResult } from "../auth.service.js";
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  looksLikeTotp,
  otpauthUri,
  verifyTotp,
} from "./totp.js";

/**
 * Verificação em duas etapas (PRODUCT_SPEC §6.2): TOTP + códigos de recuperação.
 * Segredo cifrado na aplicação (AES-256-GCM, contexto ligado ao usuário); códigos de
 * recuperação guardados só como hash. Obrigatória para ADMIN e SUPER_ADMIN.
 */

export const ADMIN_ROLES: ReadonlySet<User["role"]> = new Set(["ADMIN", "SUPER_ADMIN"]);
/** Tempo para digitar o código depois de acertar a senha. */
export const CHALLENGE_TTL_MS = 5 * 60_000;
const CHALLENGE_CONTEXT = "auth:2fa-challenge";
const secretContext = totpSecretContext;

export const TWO_FACTOR_MESSAGES = {
  codeInvalid: "Código inválido. Confira o aplicativo autenticador e tente de novo.",
  alreadyEnabled: "A verificação em duas etapas já está ativa.",
  setupNotStarted: "Comece a configuração novamente.",
  notEnabled: "A verificação em duas etapas não está ativa.",
} as const;

export function twoFactorSetupRequired(user: Pick<User, "role">, enabled: boolean): boolean {
  return ADMIN_ROLES.has(user.role) && !enabled;
}

export async function hasTwoFactor(db: Db, userId: string): Promise<boolean> {
  const record = await db.twoFactorSecret.findUnique({
    where: { userId },
    select: { confirmedAt: true },
  });
  return Boolean(record?.confirmedAt);
}

// ---- Desafio do login (entre a senha e o código) ----

const challengeSchema = z.object({
  userId: z.uuid(),
  /** Troca de senha depois da emissão invalida o desafio. */
  passwordChangedAt: z.number().int().nullable(),
  expiresAt: z.number().int(),
});

export function issueTwoFactorChallenge(deps: AuthDeps, user: User, now: Date): string {
  return deps.encryptor.encrypt(
    JSON.stringify({
      userId: user.id,
      passwordChangedAt: user.passwordChangedAt?.getTime() ?? null,
      expiresAt: now.getTime() + CHALLENGE_TTL_MS,
    }),
    CHALLENGE_CONTEXT,
  );
}

function readChallenge(deps: AuthDeps, token: string, now: Date) {
  let raw: unknown;
  try {
    raw = JSON.parse(deps.encryptor.decrypt(token, CHALLENGE_CONTEXT));
  } catch (error) {
    if (error instanceof DecryptionError || error instanceof SyntaxError) return null;
    throw error;
  }
  const parsed = challengeSchema.safeParse(raw);
  if (!parsed.success || parsed.data.expiresAt <= now.getTime()) return null;
  return parsed.data;
}

// ---- Conferência do segundo fator ----

type SecondFactorResult =
  { method: "totp" } | { method: "recovery_code"; remaining: number } | null;

/** Confere código do aplicativo ou de recuperação e o CONSOME (nenhum vale duas vezes). */
async function consumeSecondFactor(
  deps: AuthDeps,
  tx: Db,
  userId: string,
  rawCode: string,
  now: Date,
): Promise<SecondFactorResult> {
  const record = await tx.twoFactorSecret.findUnique({ where: { userId } });
  if (!record?.confirmedAt) return null;

  const code = rawCode.replace(/\s/g, "");
  if (looksLikeTotp(code)) {
    const secret = deps.encryptor.decrypt(record.secretEncrypted, secretContext(userId));
    const step = verifyTotp(secret, code, now, record.lastUsedTimeStep);
    if (step === null) return null;
    // Condição no WHERE: duas requisições com o mesmo código não passam ambas.
    const updated = await tx.twoFactorSecret.updateMany({
      where: {
        id: record.id,
        OR: [{ lastUsedTimeStep: null }, { lastUsedTimeStep: { lt: step } }],
      },
      data: { lastUsedTimeStep: step },
    });
    return updated.count === 1 ? { method: "totp" } : null;
  }

  const used = await tx.recoveryCode.updateMany({
    where: { userId, codeHash: hashRecoveryCode(code), usedAt: null },
    data: { usedAt: now },
  });
  if (used.count !== 1) return null;
  const remaining = await tx.recoveryCode.count({ where: { userId, usedAt: null } });
  return { method: "recovery_code", remaining };
}

async function replaceRecoveryCodes(tx: Db, userId: string): Promise<string[]> {
  const codes = generateRecoveryCodes();
  await tx.recoveryCode.deleteMany({ where: { userId } });
  await tx.recoveryCode.createMany({
    data: codes.map((code) => ({ userId, codeHash: hashRecoveryCode(code) })),
  });
  return codes;
}

async function notify(
  deps: AuthDeps,
  tx: Db,
  user: User,
  subject: string,
  sentence: string,
  now: Date,
): Promise<void> {
  await enqueueEmail(
    deps,
    securityNoticeMessage({
      to: user.email,
      displayName: user.displayName,
      subject,
      sentence,
      when: formatDateTimeSaoPaulo(now),
      resetUrl: new URL("/esqueci-a-senha", deps.config.APP_WEB_URL).toString(),
    }),
    { tx },
  );
}

async function activeUser(deps: AuthDeps, userId: string): Promise<User> {
  const user = await findActiveUserById(deps.prisma, userId);
  if (!user || user.status !== "ACTIVE") throw new UnauthorizedError();
  return user;
}

function invalidCode(field = "body.code"): ValidationError {
  return new ValidationError([{ field, message: TWO_FACTOR_MESSAGES.codeInvalid }]);
}

// ---- Login: segundo passo ----

export async function loginWithSecondFactor(
  deps: AuthDeps,
  input: { challengeToken: string; code: string },
  meta: RequestMeta,
  currentSessionId: string | null,
  now = new Date(),
): Promise<LoginResult> {
  const challenge = readChallenge(deps, input.challengeToken, now);
  const user = challenge ? await findActiveUserById(deps.prisma, challenge.userId) : null;
  if (
    !challenge ||
    !user ||
    user.status !== "ACTIVE" ||
    (user.passwordChangedAt?.getTime() ?? null) !== challenge.passwordChangedAt
  ) {
    // Desafio vencido ou adulterado: volta para o início do login.
    throw new UnauthorizedError();
  }
  await assertNotLocked(deps, THROTTLE.twoFactorAccount, user.id, now);

  const result = await deps.prisma.$transaction(async (tx) => {
    const factor = await consumeSecondFactor(deps, tx, user.id, input.code, now);
    if (!factor) return null;
    if (factor.method === "recovery_code") {
      await notify(
        deps,
        tx,
        user,
        "Código de recuperação usado",
        `Um código de recuperação foi usado para entrar na sua conta. Restam ${factor.remaining}.`,
        now,
      );
    }
    return establishSession(deps, tx, user, meta, currentSessionId, factor.method, now);
  });

  if (!result) {
    await recordAudit(
      deps.prisma,
      {
        action: "auth.login.two_factor_failed",
        actorType: "USER",
        actorUserId: user.id,
        resourceType: "User",
        resourceId: user.id,
      },
      meta,
    );
    await registerFailure(deps, THROTTLE.twoFactorAccount, user.id, meta, now);
    throw new InvalidTwoFactorCodeError();
  }
  await clearFailures(deps, THROTTLE.twoFactorAccount, user.id);
  return result;
}

// ---- Configuração ----

export async function startTwoFactorSetup(
  deps: AuthDeps,
  auth: { userId: string },
  currentPassword: string,
  meta: RequestMeta,
): Promise<{ secret: string; otpauthUri: string }> {
  const user = await activeUser(deps, auth.userId);
  await assertCurrentPassword(deps, user, currentPassword, meta);
  if (await hasTwoFactor(deps.prisma, user.id)) {
    throw new ConflictError(TWO_FACTOR_MESSAGES.alreadyEnabled);
  }
  const secret = generateTotpSecret();
  const data = {
    secretEncrypted: deps.encryptor.encrypt(secret, secretContext(user.id)),
    keyVersion: deps.encryptor.activeVersion,
    confirmedAt: null,
    lastUsedTimeStep: null,
  };
  await deps.prisma.$transaction(async (tx) => {
    // Configuração anterior não confirmada é substituída.
    await tx.twoFactorSecret.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...data },
      update: data,
    });
    await recordAudit(
      tx,
      {
        action: "auth.two_factor.setup_started",
        actorType: "USER",
        actorUserId: user.id,
        resourceType: "User",
        resourceId: user.id,
      },
      meta,
    );
  });
  return { secret, otpauthUri: otpauthUri({ issuer: BRAND.name, account: user.email, secret }) };
}

/**
 * Primeiro código correto ativa a verificação e gera os códigos de recuperação.
 * As OUTRAS sessões são encerradas: foram abertas sem o segundo fator e não podem herdar
 * acesso que exige 2FA (ex.: painel administrativo).
 */
export async function confirmTwoFactorSetup(
  deps: AuthDeps,
  auth: { userId: string; sessionId: string },
  code: string,
  meta: RequestMeta,
  now = new Date(),
): Promise<string[]> {
  const user = await activeUser(deps, auth.userId);
  const record = await deps.prisma.twoFactorSecret.findUnique({ where: { userId: user.id } });
  if (!record) throw new ConflictError(TWO_FACTOR_MESSAGES.setupNotStarted);
  if (record.confirmedAt) throw new ConflictError(TWO_FACTOR_MESSAGES.alreadyEnabled);

  const secret = deps.encryptor.decrypt(record.secretEncrypted, secretContext(user.id));
  await assertNotLocked(deps, THROTTLE.twoFactorAccount, user.id, now);
  const step = verifyTotp(secret, code, now, null);
  if (step === null) {
    await registerFailure(deps, THROTTLE.twoFactorAccount, user.id, meta, now);
    throw invalidCode();
  }

  return deps.prisma.$transaction(async (tx) => {
    const updated = await tx.twoFactorSecret.updateMany({
      where: { id: record.id, confirmedAt: null },
      data: { confirmedAt: now, lastUsedTimeStep: step },
    });
    if (updated.count !== 1) throw new ConflictError(TWO_FACTOR_MESSAGES.alreadyEnabled);
    const codes = await replaceRecoveryCodes(tx, user.id);
    await revokeOtherSessions(tx, user.id, auth.sessionId, "two_factor_enabled", now);
    await notify(
      deps,
      tx,
      user,
      "Verificação em duas etapas ativada",
      "A verificação em duas etapas foi ativada na sua conta.",
      now,
    );
    await recordAudit(
      tx,
      {
        action: "auth.two_factor.enabled",
        actorType: "USER",
        actorUserId: user.id,
        resourceType: "User",
        resourceId: user.id,
      },
      meta,
    );
    return codes;
  });
}

/**
 * Confirmação do segundo fator para ações sensíveis fora do login (dados de recebimento e
 * repasse, §10.7). Consome o código (não vale de novo) e conta as falhas com a mesma trava do
 * login. A falha é gravada fora da transação, para não se perder quando ela for desfeita.
 */
export async function confirmSecondFactor(
  deps: AuthDeps,
  tx: Db,
  userId: string,
  code: string,
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  await assertNotLocked(deps, THROTTLE.twoFactorAccount, userId, now);
  if (!(await consumeSecondFactor(deps, tx, userId, code, now))) {
    await registerFailure(deps, THROTTLE.twoFactorAccount, userId, meta, now);
    throw invalidCode();
  }
}

/** Senha atual + código. Contas administrativas não podem desativar (obrigatória). */
export async function disableTwoFactor(
  deps: AuthDeps,
  auth: { userId: string },
  input: { currentPassword: string; code: string },
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  const user = await activeUser(deps, auth.userId);
  if (ADMIN_ROLES.has(user.role)) throw new ForbiddenError("two_factor_mandatory");
  await assertCurrentPassword(deps, user, input.currentPassword, meta);
  if (!(await hasTwoFactor(deps.prisma, user.id))) {
    throw new ConflictError(TWO_FACTOR_MESSAGES.notEnabled);
  }
  await assertNotLocked(deps, THROTTLE.twoFactorAccount, user.id, now);
  await deps.prisma.$transaction(async (tx) => {
    if (!(await consumeSecondFactor(deps, tx, user.id, input.code, now))) {
      // Conta fora da transação (que será desfeita), para a falha não se perder.
      await registerFailure(deps, THROTTLE.twoFactorAccount, user.id, meta, now);
      throw invalidCode();
    }
    await tx.recoveryCode.deleteMany({ where: { userId: user.id } });
    await tx.twoFactorSecret.delete({ where: { userId: user.id } });
    await notify(
      deps,
      tx,
      user,
      "Verificação em duas etapas desativada",
      "A verificação em duas etapas foi desativada na sua conta.",
      now,
    );
    await recordAudit(
      tx,
      {
        action: "auth.two_factor.disabled",
        actorType: "USER",
        actorUserId: user.id,
        resourceType: "User",
        resourceId: user.id,
      },
      meta,
    );
  });
}

/** Novos códigos de recuperação (os anteriores deixam de valer). */
export async function regenerateRecoveryCodes(
  deps: AuthDeps,
  auth: { userId: string },
  input: { currentPassword: string; code: string },
  meta: RequestMeta,
  now = new Date(),
): Promise<string[]> {
  const user = await activeUser(deps, auth.userId);
  await assertCurrentPassword(deps, user, input.currentPassword, meta);
  if (!(await hasTwoFactor(deps.prisma, user.id))) {
    throw new ConflictError(TWO_FACTOR_MESSAGES.notEnabled);
  }
  await assertNotLocked(deps, THROTTLE.twoFactorAccount, user.id, now);
  return deps.prisma.$transaction(async (tx) => {
    if (!(await consumeSecondFactor(deps, tx, user.id, input.code, now))) {
      // Conta fora da transação (que será desfeita), para a falha não se perder.
      await registerFailure(deps, THROTTLE.twoFactorAccount, user.id, meta, now);
      throw invalidCode();
    }
    const codes = await replaceRecoveryCodes(tx, user.id);
    await notify(
      deps,
      tx,
      user,
      "Novos códigos de recuperação",
      "Novos códigos de recuperação foram gerados; os anteriores deixaram de valer.",
      now,
    );
    await recordAudit(
      tx,
      {
        action: "auth.two_factor.recovery_codes_regenerated",
        actorType: "USER",
        actorUserId: user.id,
        resourceType: "User",
        resourceId: user.id,
      },
      meta,
    );
    return codes;
  });
}

/**
 * Confere (e consome) o segundo fator numa ação sensível fora do login, como excluir a conta.
 * Falhas contam no mesmo bloqueio da verificação em duas etapas.
 */
export async function assertSecondFactor(
  deps: AuthDeps,
  userId: string,
  code: string,
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  await assertNotLocked(deps, THROTTLE.twoFactorAccount, userId, now);
  const result = await deps.prisma.$transaction((tx) =>
    consumeSecondFactor(deps, tx, userId, code, now),
  );
  if (!result) {
    await registerFailure(deps, THROTTLE.twoFactorAccount, userId, meta, now);
    throw invalidCode();
  }
}
