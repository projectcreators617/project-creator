/**
 * Saldos e repasses do criador (§10.7, D33–D35, D38). O saldo vem sempre do ledger:
 * pendente → disponível (job de liberação, D33) → em repasse (pedido) → pago. Repasses são
 * simulados até a aprovação do fundador (isTest). Documento e chave Pix ficam cifrados.
 */
import { payoutAccountContext } from "../../shared/security/reencrypt.js";
import { randomUUID } from "node:crypto";
import {
  maskCnpj,
  maskCpf,
  normalizeCnpj,
  normalizeCpf,
  normalizePixKey,
  formatBRL,
  type AdminPayout,
  type CreatorFinance,
  type NotificationType,
  type PayoutAccount as PayoutAccountView,
  type PayoutAccountInput,
  type PayoutBlocker,
  type PayoutStatus,
  type Payout as PayoutView,
  type PixKeyType,
} from "@pc/contracts";
import { Prisma, type PrismaClient } from "@pc/db";
import type { PgBoss } from "pg-boss";
import type { Config } from "../../config/env.js";
import { creatorFinanceNoticeMessage } from "../../emails/templates.js";
import { enqueueEmail } from "../../jobs/email.job.js";
import { ProviderRequestError, type PaymentProvider } from "../../providers/payments/index.js";
import { formatDateTimeSaoPaulo } from "../../shared/dates.js";
import type { Db, RequestMeta } from "../../shared/db.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../shared/errors.js";
import type { DataEncryptor } from "../../shared/security/encryption.js";
import { recordAudit } from "../audit/audit.service.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { confirmSecondFactor, hasTwoFactor } from "../auth/two-factor/two-factor.service.js";
import {
  creatorLedgerBalances,
  recordBalanceRelease,
  recordPayoutReserve,
  recordPayoutSettle,
  reverseTransaction,
} from "../ledger/ledger.service.js";
import { notify } from "../notifications/notifications.service.js";
import { getFinanceParameters } from "../settings/settings.service.js";

export interface PayoutDeps {
  config: Config;
  prisma: PrismaClient;
  boss: PgBoss;
  encryptor: DataEncryptor;
  provider: PaymentProvider;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const OPEN: PayoutStatus[] = ["REQUESTED", "APPROVED", "PROCESSING"];
const FINANCE_PATH = "/criador/financeiro";

const encryptionContext = payoutAccountContext;

// --- Máscaras (a tela e a auditoria nunca veem documento ou chave inteiros) ------------------

function maskPixKey(type: PixKeyType, key: string): string {
  switch (type) {
    case "CPF":
      return maskCpf(key);
    case "CNPJ":
      return maskCnpj(key);
    case "EMAIL": {
      const [user = "", domain = ""] = key.split("@");
      return `${user.slice(0, 1)}***@${domain}`;
    }
    case "PHONE":
      return `${key.slice(0, 5)} *****-${key.slice(-4)}`;
    case "EVP":
      return `${key.slice(0, 4)}…${key.slice(-4)}`;
  }
}

// --- Leitura ------------------------------------------------------------------------------

type PayoutRow = Prisma.PayoutGetPayload<{ include: { payoutAccount: true } }>;

function toPayoutView(row: PayoutRow): PayoutView {
  return {
    id: row.id,
    amountCents: row.amountCents,
    status: row.status,
    isTest: row.isTest,
    pixKeyMasked: row.payoutAccount.pixKeyMasked,
    rejectionReason: row.rejectionReason,
    failureReason: row.failureReason,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    paidAt: row.paidAt?.toISOString() ?? null,
  };
}

function toAccountView(row: {
  id: string;
  personType: PayoutAccountView["personType"];
  holderName: string;
  documentMasked: string;
  pixKeyType: PixKeyType;
  pixKeyMasked: string;
  keyCheck: string;
  createdAt: Date;
}): PayoutAccountView {
  return {
    id: row.id,
    personType: row.personType,
    holderName: row.holderName,
    documentMasked: row.documentMasked,
    pixKeyType: row.pixKeyType,
    pixKeyMasked: row.pixKeyMasked,
    simulatedCheck: row.keyCheck === "SANDBOX",
    createdAt: row.createdAt.toISOString(),
  };
}

async function ownCreator(db: Db, userId: string) {
  const creator = await db.creatorProfile.findUnique({
    where: { userId },
    select: { id: true, status: true, kycApprovedAt: true },
  });
  if (!creator) throw new ForbiddenError();
  return creator;
}

/** Trava o perfil do criador até o fim da transação: um pedido por vez (§3, concorrência). */
async function lockCreator(tx: Db, userId: string) {
  const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
    SELECT "id", "status"::text AS "status" FROM "CreatorProfile"
    WHERE "userId" = ${userId}::uuid FOR UPDATE`;
  const creator = rows[0];
  if (!creator) throw new ForbiddenError();
  if (creator.status === "SUSPENDED" || creator.status === "CLOSED") {
    throw new ForbiddenError("account_unavailable");
  }
  return creator;
}

/** Repasses bloqueados até esta data depois de trocar os dados de recebimento (§10.7). */
async function accountLockedUntil(
  db: Db,
  creatorId: string,
  current: { createdAt: Date } | null,
  lockHours: number,
  now: Date,
): Promise<Date | null> {
  if (!current) return null;
  const replaced = await db.payoutAccount.count({
    where: { creatorId, replacedAt: { not: null } },
  });
  if (replaced === 0) return null;
  const until = new Date(current.createdAt.getTime() + lockHours * HOUR_MS);
  return until > now ? until : null;
}

export async function getCreatorFinance(
  deps: Pick<PayoutDeps, "prisma">,
  auth: AuthContext,
  now = new Date(),
): Promise<CreatorFinance> {
  const db = deps.prisma;
  const creator = await ownCreator(db, auth.userId);
  const [finance, balances, account, payouts, paid, twoFactor] = await Promise.all([
    getFinanceParameters(db),
    creatorLedgerBalances(db, creator.id),
    db.payoutAccount.findFirst({ where: { creatorId: creator.id, replacedAt: null } }),
    db.payout.findMany({
      where: { creatorId: creator.id },
      include: { payoutAccount: true },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    db.payout.aggregate({
      where: { creatorId: creator.id, status: "PAID" },
      _sum: { amountCents: true },
    }),
    hasTwoFactor(db, auth.userId),
  ]);
  const lockedUntil = await accountLockedUntil(
    db,
    creator.id,
    account,
    finance.payoutDetailsLockHours,
    now,
  );
  const blockers: PayoutBlocker[] = [];
  if (!creator.kycApprovedAt) blockers.push("KYC");
  if (!twoFactor) blockers.push("TWO_FACTOR");
  if (!account) blockers.push("ACCOUNT");
  if (lockedUntil) blockers.push("ACCOUNT_LOCKED");
  if (payouts.some((payout) => OPEN.includes(payout.status))) blockers.push("OPEN_PAYOUT");
  if (balances.availableCents < finance.payoutMinCents) blockers.push("BELOW_MINIMUM");
  return {
    pendingCents: balances.pendingCents,
    availableCents: balances.availableCents,
    inPayoutCents: balances.inPayoutCents,
    paidOutCents: paid._sum.amountCents ?? 0,
    balanceReleaseDays: finance.balanceReleaseDays,
    payoutMinCents: finance.payoutMinCents,
    account: account ? toAccountView(account) : null,
    accountLockedUntil: lockedUntil?.toISOString() ?? null,
    blockers,
    payouts: payouts.map(toPayoutView),
  };
}

// --- Avisos ao criador ----------------------------------------------------------------------

async function notifyCreator(
  deps: Pick<PayoutDeps, "config" | "boss" | "encryptor">,
  tx: Prisma.TransactionClient,
  creatorId: string,
  notice: { type: NotificationType; title: string; body: string },
) {
  const creator = await tx.creatorProfile.findUniqueOrThrow({
    where: { id: creatorId },
    select: { user: { select: { id: true, email: true, displayName: true } } },
  });
  await notify(tx, { userId: creator.user.id, ...notice, link: FINANCE_PATH });
  await enqueueEmail(
    deps,
    creatorFinanceNoticeMessage({
      to: creator.user.email,
      displayName: creator.user.displayName,
      title: notice.title,
      body: notice.body,
      url: new URL(FINANCE_PATH, deps.config.APP_WEB_URL).toString(),
    }),
    { tx },
  );
}

// --- Dados de recebimento -------------------------------------------------------------------

/**
 * Cadastra ou troca os dados de recebimento (D35). Pede o código do segundo fator. Trocar
 * bloqueia repasses por `payoutDetailsLockHours` e avisa por e-mail (§10.7). No sandbox a
 * conferência da chave em nome do titular é simulada (chave CPF/CNPJ = documento do titular).
 */
export async function savePayoutAccount(
  deps: PayoutDeps,
  auth: AuthContext,
  input: PayoutAccountInput,
  meta: RequestMeta,
  now = new Date(),
): Promise<CreatorFinance> {
  const document =
    input.personType === "INDIVIDUAL"
      ? normalizeCpf(input.document)
      : normalizeCnpj(input.document);
  const pixKey = normalizePixKey(input.pixKeyType, input.pixKey);
  if (pixKey === null) throw new ConflictError("Chave Pix inválida.");
  if (!(await hasTwoFactor(deps.prisma, auth.userId))) {
    throw new ConflictError("Ative a verificação em duas etapas antes de cadastrar a chave Pix.");
  }
  await deps.prisma.$transaction(async (tx) => {
    const creator = await lockCreator(tx, auth.userId);
    await confirmSecondFactor(deps, tx, auth.userId, input.code, meta, now);
    const previous = await tx.payoutAccount.findFirst({
      where: { creatorId: creator.id, replacedAt: null },
      select: { id: true, pixKeyMasked: true },
    });
    if (previous) {
      await tx.payoutAccount.update({ where: { id: previous.id }, data: { replacedAt: now } });
    }
    const context = encryptionContext(creator.id);
    const account = await tx.payoutAccount.create({
      data: {
        creatorId: creator.id,
        personType: input.personType,
        holderName: input.holderName,
        documentEncrypted: deps.encryptor.encrypt(document, context),
        documentMasked: input.personType === "INDIVIDUAL" ? maskCpf(document) : maskCnpj(document),
        pixKeyType: input.pixKeyType,
        pixKeyEncrypted: deps.encryptor.encrypt(pixKey, context),
        pixKeyMasked: maskPixKey(input.pixKeyType, pixKey),
        keyCheck: "SANDBOX",
        isTest: deps.provider.sandbox,
        createdByUserId: auth.userId,
        createdAt: now,
      },
    });
    await recordAudit(
      tx,
      {
        action: previous ? "payout_account.changed" : "payout_account.created",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "PayoutAccount",
        resourceId: account.id,
        ...(previous ? { before: { pixKey: previous.pixKeyMasked } } : {}),
        after: { pixKey: account.pixKeyMasked, pixKeyType: account.pixKeyType },
      },
      meta,
    );
    const finance = await getFinanceParameters(tx);
    await notifyCreator(deps, tx, creator.id, {
      type: "PAYOUT_ACCOUNT_CHANGED",
      title: previous ? "Dados de recebimento alterados" : "Chave Pix cadastrada",
      body: previous
        ? `A chave Pix de repasse mudou para ${account.pixKeyMasked} em ${formatDateTimeSaoPaulo(now)}. Por segurança, novos repasses ficam bloqueados por ${finance.payoutDetailsLockHours} horas. Se não foi você, troque sua senha e fale com o suporte.`
        : `A chave Pix ${account.pixKeyMasked} foi cadastrada para receber seus repasses em ${formatDateTimeSaoPaulo(now)}. Se não foi você, troque sua senha e fale com o suporte.`,
    });
  });
  return getCreatorFinance(deps, auth, now);
}

// --- Pedido de repasse ----------------------------------------------------------------------

function isOpenPayoutConflict(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002" &&
    JSON.stringify(error.meta ?? {}).includes("Payout_one_open_per_creator")
  );
}

const BLOCKER_MESSAGES: Record<PayoutBlocker, string> = {
  KYC: "Conclua a verificação de identidade antes de pedir repasse.",
  TWO_FACTOR: "Ative a verificação em duas etapas antes de pedir repasse.",
  ACCOUNT: "Cadastre a chave Pix de recebimento antes de pedir repasse.",
  ACCOUNT_LOCKED: "Os dados de recebimento mudaram há pouco: aguarde o fim do bloqueio.",
  OPEN_PAYOUT: "Já existe um repasse em andamento.",
  BELOW_MINIMUM: "O saldo disponível está abaixo do mínimo para repasse.",
};

/**
 * Pedido de repasse (§10.7): KYC aprovado, 2FA ativo e confirmado com código, chave Pix
 * cadastrada e fora do bloqueio, valor entre o mínimo (D34) e o disponível, um aberto por vez.
 * O valor sai do disponível na hora (reserva no ledger).
 */
export async function requestPayout(
  deps: PayoutDeps,
  auth: AuthContext,
  input: { amountCents: number; code: string },
  meta: RequestMeta,
  now = new Date(),
): Promise<CreatorFinance> {
  try {
    await deps.prisma.$transaction(async (tx) => {
      const locked = await lockCreator(tx, auth.userId);
      const state = await getCreatorFinance({ prisma: tx as PrismaClient }, auth, now);
      const blocker = state.blockers.find((item) => item !== "BELOW_MINIMUM");
      if (blocker) throw new ConflictError(BLOCKER_MESSAGES[blocker]);
      if (input.amountCents < state.payoutMinCents) {
        throw new ConflictError(`O valor mínimo de repasse é ${formatBRL(state.payoutMinCents)}.`);
      }
      if (input.amountCents > state.availableCents) {
        throw new ConflictError("O valor é maior que o saldo disponível.");
      }
      await confirmSecondFactor(deps, tx, auth.userId, input.code, meta, now);
      const account = await tx.payoutAccount.findFirstOrThrow({
        where: { creatorId: locked.id, replacedAt: null },
        select: { id: true },
      });
      const id = randomUUID();
      const reserve = await recordPayoutReserve(tx, {
        payoutId: id,
        creatorId: locked.id,
        amountCents: input.amountCents,
        occurredAt: now,
      });
      await tx.payout.create({
        data: {
          id,
          creatorId: locked.id,
          payoutAccountId: account.id,
          amountCents: input.amountCents,
          isTest: deps.provider.sandbox,
          provider: deps.provider.name,
          requestedByUserId: auth.userId,
          reserveTransactionId: reserve.id,
          createdAt: now,
        },
      });
      await recordAudit(
        tx,
        {
          action: "payout.requested",
          actorType: "USER",
          actorUserId: auth.userId,
          resourceType: "Payout",
          resourceId: id,
          after: { amountCents: input.amountCents },
        },
        meta,
      );
    });
  } catch (error) {
    if (isOpenPayoutConflict(error)) throw new ConflictError(BLOCKER_MESSAGES.OPEN_PAYOUT);
    throw error;
  }
  return getCreatorFinance(deps, auth, now);
}

// --- Administração --------------------------------------------------------------------------

type AdminPayoutRow = Prisma.PayoutGetPayload<{
  include: {
    payoutAccount: true;
    creator: { select: { id: true; handle: true; publicName: true } };
  };
}>;

function toAdminPayout(row: AdminPayoutRow): AdminPayout {
  return {
    ...toPayoutView(row),
    creator: row.creator,
    holderName: row.payoutAccount.holderName,
    documentMasked: row.payoutAccount.documentMasked,
    pixKeyType: row.payoutAccount.pixKeyType,
  };
}

const ADMIN_INCLUDE = {
  payoutAccount: true,
  creator: { select: { id: true, handle: true, publicName: true } },
} as const;

export async function listAdminPayouts(
  prisma: PrismaClient,
  status: PayoutStatus | undefined,
): Promise<{ items: AdminPayout[] }> {
  const rows = await prisma.payout.findMany({
    where: status ? { status } : {},
    include: ADMIN_INCLUDE,
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return { items: rows.map(toAdminPayout) };
}

async function lockPayout(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Payout" WHERE "id" = ${id}::uuid FOR UPDATE`;
  const payout = await tx.payout.findUnique({ where: { id } });
  if (!payout) throw new NotFoundError();
  return payout;
}

/** Quem aprova ou recusa não pode ser quem pediu (separação de funções). */
function assertNotOwn(payout: { requestedByUserId: string }, auth: AuthContext) {
  if (payout.requestedByUserId === auth.userId) {
    throw new ConflictError("Ninguém aprova ou recusa o próprio repasse.");
  }
}

export async function approvePayout(
  deps: PayoutDeps,
  auth: AuthContext,
  id: string,
  meta: RequestMeta,
  now = new Date(),
): Promise<AdminPayout> {
  await deps.prisma.$transaction(async (tx) => {
    const payout = await lockPayout(tx, id);
    assertNotOwn(payout, auth);
    if (payout.status !== "REQUESTED") throw new ConflictError("Este repasse já foi decidido.");
    await tx.payout.update({
      where: { id },
      data: { status: "APPROVED", decidedByUserId: auth.userId, decidedAt: now },
    });
    await recordAudit(
      tx,
      {
        action: "payout.approved",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "Payout",
        resourceId: id,
        after: { amountCents: payout.amountCents },
      },
      meta,
    );
  });
  await processPayout(deps, id, now);
  return toAdminPayout(
    await deps.prisma.payout.findUniqueOrThrow({ where: { id }, include: ADMIN_INCLUDE }),
  );
}

/** Desfaz a reserva: o valor volta ao disponível do criador. */
async function releaseReserve(
  tx: Prisma.TransactionClient,
  payout: { id: string; reserveTransactionId: string },
  reason: "rejected" | "failed",
  now: Date,
) {
  const reversal = await reverseTransaction(tx, {
    transactionId: payout.reserveTransactionId,
    idempotencyKey: `payout:${payout.id}:release`,
    description: `Repasse ${payout.id} ${reason === "rejected" ? "recusado" : "com falha"}: valor de volta ao disponível`,
    occurredAt: now,
  });
  return reversal.id;
}

export async function rejectPayout(
  deps: PayoutDeps,
  auth: AuthContext,
  id: string,
  reason: string,
  meta: RequestMeta,
  now = new Date(),
): Promise<AdminPayout> {
  await deps.prisma.$transaction(async (tx) => {
    const payout = await lockPayout(tx, id);
    assertNotOwn(payout, auth);
    if (payout.status !== "REQUESTED") throw new ConflictError("Este repasse já foi decidido.");
    const releaseTransactionId = await releaseReserve(tx, payout, "rejected", now);
    await tx.payout.update({
      where: { id },
      data: {
        status: "REJECTED",
        decidedByUserId: auth.userId,
        decidedAt: now,
        rejectionReason: reason,
        releaseTransactionId,
      },
    });
    await recordAudit(
      tx,
      {
        action: "payout.rejected",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "Payout",
        resourceId: id,
        after: { reason },
      },
      meta,
    );
    await notifyCreator(deps, tx, payout.creatorId, {
      type: "PAYOUT_REJECTED",
      title: "Repasse recusado",
      body: `O repasse de ${formatBRL(payout.amountCents)} foi recusado e o valor voltou ao saldo disponível. Motivo: ${reason}`,
    });
  });
  return toAdminPayout(
    await deps.prisma.payout.findUniqueOrThrow({ where: { id }, include: ADMIN_INCLUDE }),
  );
}

// --- Envio ao provedor ----------------------------------------------------------------------

export type PayoutOutcome = "PAID" | "PROCESSING" | "FAILED" | "SKIPPED";

async function markFailed(
  deps: PayoutDeps,
  id: string,
  reason: string,
  now: Date,
): Promise<PayoutOutcome> {
  await deps.prisma.$transaction(async (tx) => {
    const payout = await lockPayout(tx, id);
    if (payout.status !== "APPROVED" && payout.status !== "PROCESSING") return;
    const releaseTransactionId = await releaseReserve(tx, payout, "failed", now);
    const failureReason = reason.slice(0, 500);
    await tx.payout.update({
      where: { id },
      data: { status: "FAILED", failedAt: now, failureReason, releaseTransactionId },
    });
    await recordAudit(tx, {
      action: "payout.failed",
      actorType: "SYSTEM",
      resourceType: "Payout",
      resourceId: id,
      after: { reason: failureReason.slice(0, 300) },
    });
    await notifyCreator(deps, tx, payout.creatorId, {
      type: "PAYOUT_FAILED",
      title: "Repasse não concluído",
      body: `O repasse de ${formatBRL(payout.amountCents)} não foi concluído e o valor voltou ao saldo disponível. Confira sua chave Pix e peça de novo.`,
    });
  });
  return "FAILED";
}

/**
 * Envia um repasse aprovado ao provedor. A chave `payout:{id}` é a mesma em toda tentativa:
 * repetir (worker caiu, resposta perdida) nunca paga duas vezes. Recusa do provedor encerra o
 * repasse com falha e devolve o valor ao disponível; erro de rede fica para o job tentar de novo.
 */
export async function processPayout(
  deps: PayoutDeps,
  id: string,
  now = new Date(),
): Promise<PayoutOutcome> {
  const claimed = await deps.prisma.$transaction(async (tx) => {
    const payout = await lockPayout(tx, id);
    if (payout.status !== "APPROVED" && payout.status !== "PROCESSING") return null;
    await tx.payout.update({ where: { id }, data: { attempts: payout.attempts + 1 } });
    const account = await tx.payoutAccount.findUniqueOrThrow({
      where: { id: payout.payoutAccountId },
    });
    return { payout, account };
  });
  if (!claimed) return "SKIPPED";
  const { payout, account } = claimed;
  const context = encryptionContext(payout.creatorId);

  let result;
  try {
    result = await deps.provider.createPayout({
      reference: payout.id,
      amountCents: payout.amountCents,
      pixKeyType: account.pixKeyType,
      pixKey: deps.encryptor.decrypt(account.pixKeyEncrypted, context),
      holderDocument: deps.encryptor.decrypt(account.documentEncrypted, context),
      idempotencyKey: `payout:${payout.id}`,
    });
  } catch (error) {
    if (!(error instanceof ProviderRequestError)) throw error;
    return markFailed(deps, id, error.message, now);
  }
  if (result.status === "FAILED") {
    return markFailed(deps, id, result.failureReason ?? "Recusado pelo provedor.", now);
  }
  return deps.prisma.$transaction(async (tx) => {
    const current = await lockPayout(tx, id);
    if (current.status !== "APPROVED" && current.status !== "PROCESSING") return "SKIPPED";
    if (result.status === "PROCESSING") {
      await tx.payout.update({
        where: { id },
        data: { status: "PROCESSING", providerPayoutId: result.id },
      });
      return "PROCESSING";
    }
    const settle = await recordPayoutSettle(tx, {
      payoutId: id,
      creatorId: current.creatorId,
      amountCents: current.amountCents,
      occurredAt: now,
    });
    await tx.payout.update({
      where: { id },
      data: {
        status: "PAID",
        providerPayoutId: result.id,
        paidAt: now,
        settleTransactionId: settle.id,
      },
    });
    await recordAudit(tx, {
      action: "payout.paid",
      actorType: "SYSTEM",
      resourceType: "Payout",
      resourceId: id,
      after: { providerPayoutId: result.id, test: current.isTest },
    });
    await notifyCreator(deps, tx, current.creatorId, {
      type: "PAYOUT_PAID",
      title: current.isTest ? "Repasse simulado concluído" : "Repasse pago",
      body: current.isTest
        ? `O repasse simulado de ${formatBRL(current.amountCents)} foi concluído para a chave ${account.pixKeyMasked}. Ambiente de teste: nenhum dinheiro foi transferido.`
        : `O repasse de ${formatBRL(current.amountCents)} foi enviado para a chave ${account.pixKeyMasked}.`,
    });
    return "PAID";
  });
}

/** Job: repasses aprovados que ainda não saíram, ou em processamento no provedor. */
export async function processPendingPayouts(deps: PayoutDeps, limit = 50): Promise<number> {
  const pending = await deps.prisma.payout.findMany({
    where: { status: { in: ["APPROVED", "PROCESSING"] } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
    take: limit,
  });
  let paid = 0;
  for (const payout of pending) {
    if ((await processPayout(deps, payout.id)) === "PAID") paid += 1;
  }
  return paid;
}

// --- Liberação do saldo (D33) ---------------------------------------------------------------

/**
 * Job: libera o líquido dos pagamentos confirmados há `balanceReleaseDays` dias. Cada
 * pagamento em sua transação (trava a linha e confere de novo o estado). Um aviso por criador.
 */
export async function releaseDueBalances(
  deps: Omit<PayoutDeps, "provider">,
  now = new Date(),
  limit = 500,
): Promise<number> {
  const finance = await getFinanceParameters(deps.prisma);
  const due = new Date(now.getTime() - finance.balanceReleaseDays * DAY_MS);
  const payments = await deps.prisma.payment.findMany({
    where: {
      status: "CONFIRMED",
      balanceReleasedAt: null,
      confirmedAt: { lte: due },
      ledgerTransaction: { revenueSplit: { creatorNetCents: { gt: 0 } } },
    },
    orderBy: { confirmedAt: "asc" },
    select: { id: true },
    take: limit,
  });
  const released = new Map<string, number>();
  let count = 0;
  for (const { id } of payments) {
    const done = await deps.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const payment = await tx.payment.findUniqueOrThrow({
        where: { id },
        select: {
          status: true,
          balanceReleasedAt: true,
          ledgerTransactionId: true,
          ledgerTransaction: { select: { revenueSplit: true } },
        },
      });
      const split = payment.ledgerTransaction?.revenueSplit;
      if (payment.status !== "CONFIRMED" || payment.balanceReleasedAt || !split) return null;
      if (!payment.ledgerTransactionId) return null;
      const posted = await recordBalanceRelease(tx, {
        paymentId: id,
        captureTransactionId: payment.ledgerTransactionId,
        occurredAt: now,
      });
      await tx.payment.update({
        where: { id },
        data: { balanceReleasedAt: now, releaseTransactionId: posted.id },
      });
      return { creatorId: split.creatorId, netCents: split.creatorNetCents };
    });
    if (!done) continue;
    count += 1;
    released.set(done.creatorId, (released.get(done.creatorId) ?? 0) + done.netCents);
  }
  for (const [creatorId, cents] of released) {
    await deps.prisma.$transaction((tx) =>
      notifyCreator(deps, tx, creatorId, {
        type: "CREATOR_BALANCE_RELEASED",
        title: "Saldo liberado",
        body: `${formatBRL(cents)} passaram para o seu saldo disponível e já podem ser repassados.`,
      }),
    );
  }
  return count;
}
