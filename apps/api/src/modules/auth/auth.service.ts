import {
  ageOn,
  AUTH_MESSAGES,
  MIN_AGE_YEARS,
  type LoginRequest,
  type RegisterRequest,
} from "@pc/contracts";
import type { PrismaClient, User } from "@pc/db";
import type { PgBoss } from "pg-boss";
import type { Config } from "../../config/env.js";
import {
  accountAlreadyExistsMessage,
  newDeviceLoginMessage,
  verifyEmailMessage,
} from "../../emails/templates.js";
import { enqueueEmail } from "../../jobs/email.job.js";
import { addHours, formatDateTimeSaoPaulo, todayInSaoPaulo } from "../../shared/dates.js";
import type { Db, RequestMeta } from "../../shared/db.js";
import {
  ForbiddenError,
  InvalidCredentialsError,
  InvalidTokenError,
  ValidationError,
} from "../../shared/errors.js";
import type { DataEncryptor } from "../../shared/security/encryption.js";
import {
  dummyPasswordHash,
  hashPassword,
  passwordNeedsRehash,
  verifyPassword,
} from "../../shared/security/password.js";
import { generateToken, hashToken } from "../../shared/security/tokens.js";
import { recordAudit } from "../audit/audit.service.js";
import { assertSignupAllowed } from "../access/access.service.js";
import { getLegalVersions } from "../settings/settings.service.js";
import {
  createUser,
  findActiveUserByEmail,
  markEmailVerified,
  recordConsents,
  updatePasswordHash,
} from "../users/users.repository.js";
import { checkPassword, PASSWORD_POLICY_MESSAGES } from "./password-policy/password-policy.js";
import { createSession, revokeSession } from "./session.service.js";
import { describeUserAgent } from "./user-agent.js";
import {
  allowEmailTo,
  assertNotLocked,
  clearFailures,
  ipThrottleValue,
  registerFailure,
  THROTTLE,
} from "./throttle/throttle.service.js";
import { hasTwoFactor, issueTwoFactorChallenge } from "./two-factor/two-factor.service.js";

/** Quantas sessões recentes são consideradas para reconhecer um dispositivo. */
const KNOWN_DEVICE_LOOKBACK = 50;

export interface AuthDeps {
  config: Config;
  prisma: PrismaClient;
  boss: PgBoss;
  encryptor: DataEncryptor;
}

export type LoginOutcome =
  ({ kind: "session" } & LoginResult) | { kind: "two_factor"; challengeToken: string };

export interface LoginResult {
  sessionId: string;
  token: string;
  expiresAt: Date;
  user: Pick<User, "id" | "email" | "displayName" | "role" | "adminRoles" | "emailVerifiedAt"> & {
    twoFactorEnabled: boolean;
  };
}

export function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

/** Cria token de verificação (invalidando os anteriores) e enfileira o e-mail, na mesma transação. */
async function issueEmailVerification(
  deps: AuthDeps,
  tx: Db,
  user: Pick<User, "id" | "email" | "displayName">,
  now: Date,
): Promise<void> {
  const { config } = deps;
  await tx.emailVerificationToken.updateMany({
    where: { userId: user.id, usedAt: null },
    data: { usedAt: now },
  });
  const token = generateToken();
  await tx.emailVerificationToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: addHours(now, config.EMAIL_VERIFICATION_TTL_HOURS),
    },
  });
  const url = new URL("/verificar-email", config.APP_WEB_URL);
  // Token no fragmento (#): não vai para logs de servidor nem para o cabeçalho Referer.
  url.hash = `token=${token}`;
  await enqueueEmail(
    deps,
    verifyEmailMessage({
      to: user.email,
      displayName: user.displayName,
      url: url.toString(),
      ttlHours: config.EMAIL_VERIFICATION_TTL_HOURS,
    }),
    { tx },
  );
}

/**
 * Cadastro (§6.2). A resposta é SEMPRE a mesma (202), exista ou não conta com o e-mail:
 * quem já tem conta recebe um aviso por e-mail. Assim o cadastro não revela contas.
 */
export async function register(
  deps: AuthDeps,
  input: RegisterRequest,
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  if (ageOn(input.birthDate, todayInSaoPaulo(now)) < MIN_AGE_YEARS) {
    throw new ValidationError([{ field: "body.birthDate", message: AUTH_MESSAGES.underage }]);
  }
  const problem = checkPassword(input.password, {
    email: input.email,
    displayName: input.displayName,
  });
  if (problem) {
    throw new ValidationError([
      { field: "body.password", message: PASSWORD_POLICY_MESSAGES[problem] },
    ]);
  }

  // Lançamento controlado: e-mail fora da lista de convidados não cria conta (nem revela se existe).
  await assertSignupAllowed(deps.prisma, input.email);

  // Hash sempre, para o tempo de resposta não revelar se a conta existe.
  const passwordHash = await hashPassword(input.password);
  const { prisma, config } = deps;

  const existing = await findActiveUserByEmail(prisma, input.email);
  if (existing) {
    const emailPolicy = existing.emailVerifiedAt
      ? THROTTLE.accountExistsEmail
      : THROTTLE.verificationEmail;
    // Limite por destinatário: o cadastro não pode virar ferramenta para lotar a caixa de alguém.
    const emailAllowed = await allowEmailTo(deps, emailPolicy, existing.email, meta, now);
    await prisma.$transaction(async (tx) => {
      // Acima do limite, nada é enviado; a resposta continua a mesma.
      if (emailAllowed && !existing.emailVerifiedAt) {
        await issueEmailVerification(deps, tx, existing, now);
      } else if (emailAllowed) {
        await enqueueEmail(
          deps,
          accountAlreadyExistsMessage({
            to: existing.email,
            displayName: existing.displayName,
            loginUrl: new URL("/entrar", config.APP_WEB_URL).toString(),
            resetUrl: new URL("/esqueci-a-senha", config.APP_WEB_URL).toString(),
          }),
          { tx },
        );
      }
      await recordAudit(
        tx,
        {
          action: "auth.register.existing_email",
          actorType: "SYSTEM",
          resourceType: "User",
          resourceId: existing.id,
          after: { emailSent: emailAllowed },
        },
        meta,
      );
    });
    return;
  }

  const legal = await getLegalVersions(prisma);
  try {
    await prisma.$transaction(async (tx) => {
      const user = await createUser(tx, {
        email: input.email,
        passwordHash,
        displayName: input.displayName,
        birthDate: new Date(`${input.birthDate}T00:00:00Z`),
      });
      await recordConsents(
        tx,
        user.id,
        [
          { kind: "TERMS_OF_USE", version: legal.termsOfUse },
          { kind: "PRIVACY_POLICY", version: legal.privacyPolicy },
          { kind: "AGE_DECLARATION_18", version: "1" },
        ],
        { ipAddress: meta.ipAddress, userAgent: meta.userAgent },
      );
      await issueEmailVerification(deps, tx, user, now);
      await recordAudit(
        tx,
        {
          action: "auth.register",
          actorType: "USER",
          actorUserId: user.id,
          resourceType: "User",
          resourceId: user.id,
        },
        meta,
      );
    });
  } catch (error) {
    // Cadastro simultâneo com o mesmo e-mail: o outro venceu. Mesma resposta genérica.
    if (isUniqueViolation(error)) return;
    throw error;
  }
}

/** Confirma o e-mail com o token do link. Token é de uso único e expira. */
export async function verifyEmail(
  deps: AuthDeps,
  token: string,
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  await deps.prisma.$transaction(async (tx) => {
    const record = await tx.emailVerificationToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    if (!record || record.usedAt || record.expiresAt <= now || record.user.deletedAt) {
      throw new InvalidTokenError();
    }
    // Condição no WHERE: duas requisições com o mesmo token não passam ambas.
    const claimed = await tx.emailVerificationToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: now },
    });
    if (claimed.count === 0) throw new InvalidTokenError();
    await tx.emailVerificationToken.updateMany({
      where: { userId: record.userId, usedAt: null },
      data: { usedAt: now },
    });
    if (!record.user.emailVerifiedAt) await markEmailVerified(tx, record.userId, now);
    await recordAudit(
      tx,
      {
        action: "auth.email.verified",
        actorType: "USER",
        actorUserId: record.userId,
        resourceType: "User",
        resourceId: record.userId,
      },
      meta,
    );
  });
}

/** Reenvia a confirmação. Resposta sempre igual, exista ou não a conta. */
export async function resendVerification(
  deps: AuthDeps,
  email: string,
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  const user = await findActiveUserByEmail(deps.prisma, email);
  if (!user || user.emailVerifiedAt) return;
  if (!(await allowEmailTo(deps, THROTTLE.verificationEmail, user.email, meta, now))) return;
  await deps.prisma.$transaction(async (tx) => {
    await issueEmailVerification(deps, tx, user, now);
    await recordAudit(
      tx,
      {
        action: "auth.email.verification_resent",
        actorType: "USER",
        actorUserId: user.id,
        resourceType: "User",
        resourceId: user.id,
      },
      meta,
    );
  });
}

/**
 * Login (§6.2). E-mail inexistente e senha errada dão a MESMA resposta e o mesmo custo de
 * tempo. Conta suspensa só é informada a quem acertou a senha.
 */
export async function login(
  deps: AuthDeps,
  input: LoginRequest,
  meta: RequestMeta,
  currentSessionId: string | null,
  now = new Date(),
): Promise<LoginOutcome> {
  const { prisma } = deps;
  // Bloqueio vale também para e-mail sem conta: o comportamento não revela se ela existe.
  const ip = meta.ipAddress ? ipThrottleValue(meta.ipAddress) : null;
  if (ip) await assertNotLocked(deps, THROTTLE.loginIp, ip, now);
  await assertNotLocked(deps, THROTTLE.loginAccount, input.email, now);
  const user = await findActiveUserByEmail(prisma, input.email);
  const passwordOk = await verifyPassword(
    user?.passwordHash ?? (await dummyPasswordHash()),
    input.password,
  );

  if (!user || !passwordOk) {
    await recordAudit(
      prisma,
      {
        action: "auth.login.failed",
        actorType: "SYSTEM",
        actorUserId: null,
        ...(user ? { resourceType: "User", resourceId: user.id } : {}),
        after: { reason: user ? "wrong_password" : "unknown_email" },
      },
      meta,
    );
    await registerFailure(deps, THROTTLE.loginAccount, input.email, meta, now);
    if (ip) await registerFailure(deps, THROTTLE.loginIp, ip, meta, now);
    throw new InvalidCredentialsError();
  }
  await clearFailures(deps, THROTTLE.loginAccount, input.email);
  if (user.status !== "ACTIVE") {
    await recordAudit(
      prisma,
      {
        action: "auth.login.blocked",
        actorType: "USER",
        actorUserId: user.id,
        resourceType: "User",
        resourceId: user.id,
        after: { status: user.status },
      },
      meta,
    );
    throw new ForbiddenError("account_unavailable");
  }

  if (passwordNeedsRehash(user.passwordHash)) {
    await updatePasswordHash(prisma, user.id, await hashPassword(input.password));
  }

  if (await hasTwoFactor(prisma, user.id)) {
    await recordAudit(
      prisma,
      {
        action: "auth.login.two_factor_pending",
        actorType: "USER",
        actorUserId: user.id,
        resourceType: "User",
        resourceId: user.id,
      },
      meta,
    );
    return { kind: "two_factor", challengeToken: issueTwoFactorChallenge(deps, user, now) };
  }

  const result = await prisma.$transaction((tx) =>
    establishSession(deps, tx, user, meta, currentSessionId, "password", now),
  );
  return { kind: "session", ...result };
}

/**
 * Cria a sessão de um login já comprovado (senha, e segundo fator quando houver):
 * encerra a sessão anterior do navegador, alerta dispositivo novo e audita.
 */
export async function establishSession(
  deps: AuthDeps,
  tx: Db,
  user: User,
  meta: RequestMeta,
  currentSessionId: string | null,
  method: "password" | "totp" | "recovery_code",
  now: Date,
): Promise<LoginResult> {
  const { config } = deps;
  // Sessão anterior deste navegador é encerrada: nova sessão a cada login (fixação de sessão).
  if (currentSessionId) await revokeSession(tx, currentSessionId, "replaced_by_login", now);
  // Alerta de dispositivo desconhecido (§6.2): navegador nunca visto nas sessões recentes.
  // O primeiro login da conta não gera alerta.
  const recent = await tx.session.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: KNOWN_DEVICE_LOOKBACK,
    select: { userAgent: true },
  });
  if (recent.length > 0 && !recent.some((session) => session.userAgent === meta.userAgent)) {
    await enqueueEmail(
      deps,
      newDeviceLoginMessage({
        to: user.email,
        displayName: user.displayName,
        device: describeUserAgent(meta.userAgent) ?? "dispositivo desconhecido",
        when: formatDateTimeSaoPaulo(now),
        resetUrl: new URL("/esqueci-a-senha", config.APP_WEB_URL).toString(),
      }),
      { tx },
    );
  }
  const session = await createSession(tx, user.id, config, meta, now);
  await recordAudit(
    tx,
    {
      action: "auth.login.succeeded",
      after: { method },
      actorType: "USER",
      actorUserId: user.id,
      resourceType: "Session",
      resourceId: session.sessionId,
    },
    meta,
  );
  return {
    ...session,
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      adminRoles: user.adminRoles,
      emailVerifiedAt: user.emailVerifiedAt,
      twoFactorEnabled: method !== "password",
    },
  };
}

export async function logout(
  deps: AuthDeps,
  auth: { sessionId: string; userId: string },
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  await deps.prisma.$transaction(async (tx) => {
    await revokeSession(tx, auth.sessionId, "logout", now);
    await recordAudit(
      tx,
      {
        action: "auth.logout",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "Session",
        resourceId: auth.sessionId,
      },
      meta,
    );
  });
}
