/**
 * Comissão da plataforma (D30): uma regra global e exceções por criador, só por inserção
 * (o histórico nunca se perde). A regra vale a partir de `effectiveFrom`; o pagamento grava
 * a regra e o percentual que usou (RevenueSplit), então mudar a comissão não altera o passado.
 */
import {
  COMMISSION_MESSAGES,
  type AdminCommissionResponse,
  type AdminCreatorCommissionResponse,
  type CommissionRuleView,
  type CreatorCommissionInput,
  type EffectiveCommission,
  type GlobalCommissionInput,
} from "@pc/contracts";
import type { Prisma, PrismaClient } from "@pc/db";
import type { Db, RequestMeta } from "../../shared/db.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { recordAudit } from "../audit/audit.service.js";

export interface CommissionDeps {
  prisma: PrismaClient;
}

export interface ResolvedCommission extends EffectiveCommission {
  ruleId: string;
}

const latestFirst = [
  { effectiveFrom: "desc" },
  { id: "desc" },
] satisfies Prisma.CommissionRuleOrderByWithRelationInput[];

const ruleInclude = {
  createdBy: { select: { displayName: true } },
} satisfies Prisma.CommissionRuleInclude;
type RuleRow = Prisma.CommissionRuleGetPayload<{ include: typeof ruleInclude }>;

function toRuleView(rule: RuleRow): CommissionRuleView {
  return {
    id: rule.id,
    scope: rule.scope,
    basisPoints: rule.basisPoints,
    effectiveFrom: rule.effectiveFrom.toISOString(),
    reason: rule.reason,
    createdBy: rule.createdBy?.displayName ?? null,
  };
}

async function currentGlobal(db: Db, at: Date) {
  const rule = await db.commissionRule.findFirst({
    where: { scope: "GLOBAL", effectiveFrom: { lte: at } },
    orderBy: latestFirst,
  });
  // A CHECK do banco garante valor na regra global; sem regra, falta o seed:base.
  if (!rule || rule.basisPoints === null) {
    throw new Error("Comissão global ausente: rode `pnpm db:seed`.");
  }
  return { ...rule, basisPoints: rule.basisPoints };
}

function currentCreatorRule(db: Db, creatorId: string, at: Date) {
  return db.commissionRule.findFirst({
    where: { scope: "CREATOR", creatorId, effectiveFrom: { lte: at } },
    orderBy: latestFirst,
  });
}

/** Comissão que vale para o criador na data `at`: a exceção dele, se houver; senão a global. */
export async function resolveCommission(
  db: Db,
  creatorId: string,
  at: Date = new Date(),
): Promise<ResolvedCommission> {
  const own = await currentCreatorRule(db, creatorId, at);
  if (own && own.basisPoints !== null) {
    return { basisPoints: own.basisPoints, source: "CREATOR", ruleId: own.id };
  }
  const global = await currentGlobal(db, at);
  return { basisPoints: global.basisPoints, source: "GLOBAL", ruleId: global.id };
}

/**
 * Trava curta para mudanças de comissão: duas alterações simultâneas não leem o mesmo
 * "vigente" e não gravam regras com a mesma data.
 */
async function lockCommission(tx: Db) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('commission-rules', 0))`;
}

async function findCreatorOrThrow(db: Db, handle: string) {
  const creator = await db.creatorProfile.findUnique({
    where: { handle: handle.toLowerCase() },
    select: { id: true, handle: true, publicName: true },
  });
  if (!creator) throw new NotFoundError();
  return creator;
}

// --- Administração ------------------------------------------------------------------------

export async function getAdminCommission(db: Db): Promise<AdminCommissionResponse> {
  const now = new Date();
  const [global, history, creatorRules] = await Promise.all([
    currentGlobal(db, now),
    db.commissionRule.findMany({
      where: { scope: "GLOBAL" },
      include: ruleInclude,
      orderBy: latestFirst,
      take: 50,
    }),
    // A regra mais recente de cada criador; as que voltam à global (nulas) saem da lista.
    db.commissionRule.findMany({
      where: { scope: "CREATOR", effectiveFrom: { lte: now } },
      orderBy: latestFirst,
      distinct: ["creatorId"],
      include: { creator: { select: { id: true, handle: true, publicName: true } } },
    }),
  ]);
  const overrides: AdminCommissionResponse["overrides"] = [];
  for (const rule of creatorRules) {
    if (rule.basisPoints === null || !rule.creator) continue;
    overrides.push({
      creator: rule.creator,
      basisPoints: rule.basisPoints,
      effectiveFrom: rule.effectiveFrom.toISOString(),
    });
  }
  overrides.sort((a, b) => a.creator.handle.localeCompare(b.creator.handle));
  return {
    global: { basisPoints: global.basisPoints, effectiveFrom: global.effectiveFrom.toISOString() },
    globalHistory: history.map(toRuleView),
    overrides,
  };
}

export async function getAdminCreatorCommission(
  db: Db,
  handle: string,
): Promise<AdminCreatorCommissionResponse> {
  const creator = await findCreatorOrThrow(db, handle);
  const [effective, history] = await Promise.all([
    resolveCommission(db, creator.id),
    db.commissionRule.findMany({
      where: { scope: "CREATOR", creatorId: creator.id },
      include: ruleInclude,
      orderBy: latestFirst,
      take: 50,
    }),
  ]);
  return {
    creator,
    effective: { basisPoints: effective.basisPoints, source: effective.source },
    history: history.map(toRuleView),
  };
}

export async function setGlobalCommission(
  deps: CommissionDeps,
  auth: AuthContext,
  input: GlobalCommissionInput,
  meta: RequestMeta,
): Promise<AdminCommissionResponse> {
  await deps.prisma.$transaction(async (tx) => {
    await lockCommission(tx);
    const now = new Date();
    const current = await currentGlobal(tx, now);
    if (current.basisPoints === input.basisPoints) {
      throw new ConflictError(COMMISSION_MESSAGES.unchanged);
    }
    const rule = await tx.commissionRule.create({
      data: {
        scope: "GLOBAL",
        basisPoints: input.basisPoints,
        reason: input.reason,
        effectiveFrom: now,
        createdByUserId: auth.userId,
      },
    });
    await recordAudit(
      tx,
      {
        action: "commission.global.updated",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "CommissionRule",
        resourceId: rule.id,
        before: { basisPoints: current.basisPoints },
        after: { basisPoints: input.basisPoints, reason: input.reason },
      },
      meta,
    );
  });
  return getAdminCommission(deps.prisma);
}

export async function setCreatorCommission(
  deps: CommissionDeps,
  auth: AuthContext,
  handle: string,
  input: CreatorCommissionInput,
  meta: RequestMeta,
): Promise<AdminCreatorCommissionResponse> {
  const creator = await findCreatorOrThrow(deps.prisma, handle);
  await deps.prisma.$transaction(async (tx) => {
    await lockCommission(tx);
    const now = new Date();
    const current = await currentCreatorRule(tx, creator.id, now);
    const currentOverride = current?.basisPoints ?? null;
    if (input.basisPoints === null && currentOverride === null) {
      throw new ConflictError(COMMISSION_MESSAGES.noOverride);
    }
    if (input.basisPoints !== null && input.basisPoints === currentOverride) {
      throw new ConflictError(COMMISSION_MESSAGES.unchanged);
    }
    const rule = await tx.commissionRule.create({
      data: {
        scope: "CREATOR",
        creatorId: creator.id,
        basisPoints: input.basisPoints,
        reason: input.reason,
        effectiveFrom: now,
        createdByUserId: auth.userId,
      },
    });
    await recordAudit(
      tx,
      {
        action:
          input.basisPoints === null ? "commission.creator.cleared" : "commission.creator.updated",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "CreatorProfile",
        resourceId: creator.id,
        before: { basisPoints: currentOverride, ruleId: current?.id ?? null },
        after: { basisPoints: input.basisPoints, reason: input.reason, ruleId: rule.id },
      },
      meta,
    );
  });
  return getAdminCreatorCommission(deps.prisma, creator.handle);
}
