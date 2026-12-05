import { createHmac } from "node:crypto";
import { isIPv6 } from "node:net";
import type { PrismaClient } from "@pc/db";
import type { RequestMeta } from "../../../shared/db.js";
import { InvalidTokenError, RateLimitedError } from "../../../shared/errors.js";
import { recordAudit } from "../../audit/audit.service.js";

/**
 * Bloqueio progressivo (PRODUCT_SPEC §6.2) por conta, por IP e por destinatário de e-mail.
 * Complementa o rate limit por rota (por IP, em memória): este fica no banco, vale entre
 * instâncias e cresce a cada nova falha. `key` é sempre um HMAC, nunca o e-mail ou o IP.
 */
export interface ThrottlePolicy {
  scope: string;
  /** Falhas até o primeiro bloqueio. */
  threshold: number;
  /** Primeiro bloqueio; dobra a cada nova falha depois do limite. */
  baseLockSeconds: number;
  maxLockSeconds: number;
  /** Sem bloqueio ativo, o contador zera depois deste tempo desde a primeira falha. */
  resetAfterSeconds: number;
}

const MINUTE = 60;
const HOUR = 3600;

export const THROTTLE = {
  /** Senha errada para um e-mail (exista a conta ou não: mesmo comportamento). */
  loginAccount: {
    scope: "login:account",
    threshold: 5,
    baseLockSeconds: MINUTE,
    maxLockSeconds: HOUR,
    resetAfterSeconds: 24 * HOUR,
  },
  /** Senha errada vinda do mesmo IP, em qualquer conta (teste de senhas vazadas). */
  loginIp: {
    scope: "login:ip",
    threshold: 30,
    baseLockSeconds: 5 * MINUTE,
    maxLockSeconds: HOUR,
    resetAfterSeconds: HOUR,
  },
  /** Código de 2FA errado para uma conta. */
  twoFactorAccount: {
    scope: "two_factor:account",
    threshold: 5,
    baseLockSeconds: MINUTE,
    maxLockSeconds: HOUR,
    resetAfterSeconds: 24 * HOUR,
  },
  /** Link inválido (confirmação de e-mail, redefinição de senha, troca de e-mail) vindo do mesmo IP. */
  tokenIp: {
    scope: "token:ip",
    threshold: 10,
    baseLockSeconds: 5 * MINUTE,
    maxLockSeconds: HOUR,
    resetAfterSeconds: HOUR,
  },
  /** E-mails disparados por pedido anônimo, por destinatário: evita usar a plataforma para lotar a caixa de alguém. */
  verificationEmail: {
    scope: "email:verification",
    threshold: 3,
    baseLockSeconds: 15 * MINUTE,
    maxLockSeconds: 6 * HOUR,
    resetAfterSeconds: HOUR,
  },
  passwordResetEmail: {
    scope: "email:password_reset",
    threshold: 3,
    baseLockSeconds: 15 * MINUTE,
    maxLockSeconds: 6 * HOUR,
    resetAfterSeconds: HOUR,
  },
  accountExistsEmail: {
    scope: "email:account_exists",
    threshold: 2,
    baseLockSeconds: HOUR,
    maxLockSeconds: 24 * HOUR,
    resetAfterSeconds: 24 * HOUR,
  },
} as const satisfies Record<string, ThrottlePolicy>;

export interface ThrottleDeps {
  prisma: PrismaClient;
  config: { CSRF_SECRET: string };
}

function throttleKey(secret: string, scope: string, value: string): string {
  // Separação de domínio: o mesmo segredo do CSRF, com rótulo próprio, não colide com ele.
  return createHmac("sha256", secret).update(`throttle:${scope}:${value}`).digest("hex");
}

/**
 * Valor usado nos bloqueios por IP. IPv6 é agrupado no bloco /64 (o que um provedor entrega
 * a um único cliente): sem isso, trocar de endereço dentro do bloco driblaria o bloqueio.
 * Mesmo critério do rate limit por rota (@fastify/rate-limit, ipv6Subnet = 64).
 */
export function ipThrottleValue(ip: string): string {
  const address = ip.split("%")[0] ?? ip; // remove zona ("fe80::1%eth0")
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if (mapped?.[1]) return mapped[1];
  if (!isIPv6(address)) return address;

  const parts = (text: string) => (text === "" ? [] : text.split(":"));
  // IPv4 embutido no fim ocupa dois grupos de 16 bits.
  const width = (groups: string[]) => groups.reduce((n, g) => n + (g.includes(".") ? 2 : 1), 0);
  let groups: string[];
  if (address.includes("::")) {
    const [head = "", tail = ""] = address.split("::");
    const left = parts(head);
    const right = parts(tail);
    groups = [...left, ...Array<string>(8 - width(left) - width(right)).fill("0"), ...right];
  } else {
    groups = address.split(":");
  }
  const prefix = groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16));
  return `${prefix.join(":")}::/64`;
}

export function lockSecondsFor(policy: ThrottlePolicy, failures: number): number | null {
  if (failures < policy.threshold) return null;
  const doublings = Math.min(failures - policy.threshold, 30);
  return Math.min(policy.maxLockSeconds, policy.baseLockSeconds * 2 ** doublings);
}

/** Segundos restantes de bloqueio, ou null. */
export async function lockedFor(
  deps: ThrottleDeps,
  policy: ThrottlePolicy,
  value: string,
  now = new Date(),
): Promise<number | null> {
  const row = await deps.prisma.authThrottle.findUnique({
    where: {
      scope_key: {
        scope: policy.scope,
        key: throttleKey(deps.config.CSRF_SECRET, policy.scope, value),
      },
    },
    select: { lockedUntil: true },
  });
  if (!row?.lockedUntil || row.lockedUntil <= now) return null;
  return Math.max(1, Math.ceil((row.lockedUntil.getTime() - now.getTime()) / 1000));
}

/** Lança 429 (com Retry-After) se estiver bloqueado. */
export async function assertNotLocked(
  deps: ThrottleDeps,
  policy: ThrottlePolicy,
  value: string,
  now = new Date(),
): Promise<void> {
  const seconds = await lockedFor(deps, policy, value, now);
  if (seconds !== null) throw new RateLimitedError(seconds);
}

/**
 * Conta uma falha (ou um envio, nas políticas de e-mail). Atômico: a linha é travada
 * (SELECT ... FOR UPDATE) para requisições simultâneas não perderem contagem.
 * Devolve os segundos do bloqueio que COMEÇOU agora, ou null.
 */
export async function registerFailure(
  deps: ThrottleDeps,
  policy: ThrottlePolicy,
  value: string,
  meta: RequestMeta,
  now = new Date(),
): Promise<number | null> {
  const { prisma } = deps;
  const key = throttleKey(deps.config.CSRF_SECRET, policy.scope, value);
  await prisma.authThrottle.upsert({
    where: { scope_key: { scope: policy.scope, key } },
    create: { scope: policy.scope, key, windowStartedAt: now },
    update: {},
  });

  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      { id: string; failures: number; windowStartedAt: Date; lockedUntil: Date | null }[]
    >`SELECT id, failures, "windowStartedAt", "lockedUntil" FROM "AuthThrottle"
      WHERE scope = ${policy.scope} AND key = ${key} FOR UPDATE`;
    const row = rows[0];
    if (!row) throw new Error("Registro de bloqueio ausente.");

    const stillLocked = row.lockedUntil !== null && row.lockedUntil > now;
    const windowOver =
      now.getTime() - row.windowStartedAt.getTime() > policy.resetAfterSeconds * 1000;
    const restart = windowOver && !stillLocked;
    const failures = (restart ? 0 : row.failures) + 1;
    const lockSeconds = lockSecondsFor(policy, failures);

    await tx.authThrottle.update({
      where: { id: row.id },
      data: {
        failures,
        windowStartedAt: restart ? now : row.windowStartedAt,
        lockedUntil: lockSeconds
          ? new Date(now.getTime() + lockSeconds * 1000)
          : restart
            ? null
            : row.lockedUntil,
      },
    });
    if (lockSeconds) {
      await recordAudit(
        tx,
        {
          action: "auth.throttle.locked",
          actorType: "SYSTEM",
          after: { scope: policy.scope, failures, lockSeconds },
        },
        meta,
      );
    }
    return lockSeconds;
  });
}

/** Sucesso (ex.: senha certa): zera o contador daquela conta. */
export async function clearFailures(
  deps: ThrottleDeps,
  policy: ThrottlePolicy,
  value: string,
): Promise<void> {
  await deps.prisma.authThrottle.updateMany({
    where: { scope: policy.scope, key: throttleKey(deps.config.CSRF_SECRET, policy.scope, value) },
    data: { failures: 0, lockedUntil: null },
  });
}

/**
 * E-mail disparado por pedido anônimo: devolve false (sem enviar) se o destinatário já
 * recebeu o bastante. A resposta da API continua a mesma: nada é revelado.
 */
export async function allowEmailTo(
  deps: ThrottleDeps,
  policy: ThrottlePolicy,
  recipient: string,
  meta: RequestMeta,
  now = new Date(),
): Promise<boolean> {
  if ((await lockedFor(deps, policy, recipient, now)) !== null) return false;
  await registerFailure(deps, policy, recipient, meta, now);
  return true;
}

/** Links com token: falhas contam por IP; IP bloqueado recebe 429 antes de testar o token. */
export async function withTokenThrottle<T>(
  deps: ThrottleDeps,
  meta: RequestMeta,
  action: () => Promise<T>,
): Promise<T> {
  const ip = meta.ipAddress ? ipThrottleValue(meta.ipAddress) : null;
  if (ip) await assertNotLocked(deps, THROTTLE.tokenIp, ip);
  try {
    return await action();
  } catch (error) {
    if (ip && error instanceof InvalidTokenError) {
      await registerFailure(deps, THROTTLE.tokenIp, ip, meta);
    }
    throw error;
  }
}
