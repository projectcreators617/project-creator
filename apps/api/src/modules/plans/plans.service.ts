/**
 * Planos de assinatura (§9.1). O criador cria, edita, desativa e reativa; plano nunca é
 * apagado. Mudar o preço cria um novo PlanPrice (imutável): quem já assina mantém o preço
 * contratado. Toda escrita numa transação com auditoria.
 */
import {
  formatBRL,
  PLAN_MESSAGES,
  type OwnPlan,
  type OwnPlansResponse,
  type PlanInput,
  type PublicPlan,
} from "@pc/contracts";
import type { Prisma, PrismaClient } from "@pc/db";
import type { Db, RequestMeta } from "../../shared/db.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "../../shared/errors.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { recordAudit } from "../audit/audit.service.js";
import { resolveCommission } from "../commission/commission.service.js";
import { visibleCreatorWhere } from "../creators/profile.service.js";
import { getFinanceParameters, getPlanLimitsSetting } from "../settings/settings.service.js";

export interface PlanDeps {
  prisma: PrismaClient;
}

/** Preço vigente: o mais recente. */
const planInclude = {
  prices: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1 },
} satisfies Prisma.PlanInclude;

type PlanRow = Prisma.PlanGetPayload<{ include: typeof planInclude }>;

function currentPrice(plan: PlanRow) {
  const price = plan.prices[0];
  // Todo plano nasce com preço (mesma transação); sem ele, o dado está corrompido.
  if (!price) throw new Error(`Plano ${plan.id} sem preço.`);
  return price;
}

function toOwnPlan(plan: PlanRow): OwnPlan {
  const price = currentPrice(plan);
  return {
    id: plan.id,
    name: plan.name,
    description: plan.description,
    benefits: plan.benefits,
    status: plan.status,
    position: plan.position,
    price: {
      id: price.id,
      amountCents: price.amountCents,
      currency: "BRL",
      interval: price.interval,
    },
    createdAt: plan.createdAt.toISOString(),
    updatedAt: plan.updatedAt.toISOString(),
  };
}

function toPublicPlan(plan: PlanRow): PublicPlan {
  const price = currentPrice(plan);
  return {
    id: plan.id,
    name: plan.name,
    description: plan.description,
    benefits: plan.benefits,
    priceCents: price.amountCents,
    interval: price.interval,
  };
}

/**
 * Criador do usuário, com a linha travada até o fim da transação (`FOR UPDATE`): duas
 * criações simultâneas não passam juntas do limite de planos ativos (§3.4, concorrência).
 */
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

async function ownPlanOrThrow(tx: Db, creatorId: string, planId: string): Promise<PlanRow> {
  const plan = await tx.plan.findUnique({ where: { id: planId }, include: planInclude });
  // Plano de outro criador responde 404: não revela que existe.
  if (!plan || plan.creatorId !== creatorId) throw new NotFoundError();
  return plan;
}

async function assertPrice(tx: Db, priceCents: number) {
  const { planPriceMinCents, planPriceMaxCents } = await getFinanceParameters(tx);
  if (priceCents < planPriceMinCents || priceCents > planPriceMaxCents) {
    throw new ValidationError([
      {
        field: "body.priceCents",
        message: PLAN_MESSAGES.priceOutOfRange(
          formatBRL(planPriceMinCents),
          formatBRL(planPriceMaxCents),
        ),
      },
    ]);
  }
}

async function assertActiveSlot(tx: Db, creatorId: string) {
  const { maxActivePlans } = await getPlanLimitsSetting(tx);
  const active = await tx.plan.count({ where: { creatorId, status: "ACTIVE" } });
  if (active >= maxActivePlans) {
    throw new ConflictError(PLAN_MESSAGES.tooManyActive(maxActivePlans));
  }
}

async function audit(
  tx: Db,
  auth: AuthContext,
  action: string,
  plan: { id: string },
  meta: RequestMeta,
  change?: { before?: Prisma.InputJsonObject; after?: Prisma.InputJsonObject },
) {
  await recordAudit(
    tx,
    {
      action,
      actorType: "USER",
      actorUserId: auth.userId,
      resourceType: "Plan",
      resourceId: plan.id,
      ...change,
    },
    meta,
  );
}

// --- Casos de uso ------------------------------------------------------------------------

export async function listOwnPlans(deps: PlanDeps, auth: AuthContext): Promise<OwnPlansResponse> {
  const creator = await deps.prisma.creatorProfile.findUnique({
    where: { userId: auth.userId },
    select: { id: true },
  });
  if (!creator) throw new ForbiddenError();
  const [plans, finance, limits, commission] = await Promise.all([
    deps.prisma.plan.findMany({
      where: { creatorId: creator.id },
      include: planInclude,
      orderBy: [{ status: "asc" }, { position: "asc" }, { createdAt: "asc" }],
    }),
    getFinanceParameters(deps.prisma),
    getPlanLimitsSetting(deps.prisma),
    resolveCommission(deps.prisma, creator.id),
  ]);
  return {
    plans: plans.map(toOwnPlan),
    limits: {
      priceMinCents: finance.planPriceMinCents,
      priceMaxCents: finance.planPriceMaxCents,
      maxActivePlans: limits.maxActivePlans,
    },
    commission: { basisPoints: commission.basisPoints, source: commission.source },
  };
}

export async function createPlan(
  deps: PlanDeps,
  auth: AuthContext,
  input: PlanInput,
  meta: RequestMeta,
): Promise<OwnPlan> {
  return deps.prisma.$transaction(async (tx) => {
    const creator = await lockCreator(tx, auth.userId);
    await assertPrice(tx, input.priceCents);
    await assertActiveSlot(tx, creator.id);
    const last = await tx.plan.aggregate({
      where: { creatorId: creator.id },
      _max: { position: true },
    });
    const plan = await tx.plan.create({
      data: {
        creatorId: creator.id,
        name: input.name,
        description: input.description,
        benefits: input.benefits,
        position: (last._max.position ?? -1) + 1,
        prices: { create: { amountCents: input.priceCents } },
      },
      include: planInclude,
    });
    await audit(tx, auth, "plan.created", plan, meta, {
      after: { name: plan.name, priceCents: input.priceCents },
    });
    return toOwnPlan(plan);
  });
}

export async function updatePlan(
  deps: PlanDeps,
  auth: AuthContext,
  planId: string,
  input: PlanInput,
  meta: RequestMeta,
): Promise<OwnPlan> {
  return deps.prisma.$transaction(async (tx) => {
    const creator = await lockCreator(tx, auth.userId);
    const current = await ownPlanOrThrow(tx, creator.id, planId);
    const before = currentPrice(current).amountCents;
    const priceChanged = before !== input.priceCents;
    if (priceChanged) await assertPrice(tx, input.priceCents);
    const plan = await tx.plan.update({
      where: { id: current.id },
      data: {
        name: input.name,
        description: input.description,
        benefits: input.benefits,
        // Novo preço vale para novas assinaturas; quem já assina mantém o contratado (§9.1).
        ...(priceChanged ? { prices: { create: { amountCents: input.priceCents } } } : {}),
      },
      include: planInclude,
    });
    await audit(tx, auth, "plan.updated", plan, meta, {
      before: { name: current.name, priceCents: before },
      after: { name: plan.name, priceCents: input.priceCents },
    });
    return toOwnPlan(plan);
  });
}

export async function setPlanStatus(
  deps: PlanDeps,
  auth: AuthContext,
  planId: string,
  status: "ACTIVE" | "INACTIVE",
  meta: RequestMeta,
): Promise<OwnPlan> {
  return deps.prisma.$transaction(async (tx) => {
    const creator = await lockCreator(tx, auth.userId);
    const current = await ownPlanOrThrow(tx, creator.id, planId);
    if (current.status === status) return toOwnPlan(current);
    if (status === "ACTIVE") await assertActiveSlot(tx, creator.id);
    const plan = await tx.plan.update({
      where: { id: current.id },
      data: { status },
      include: planInclude,
    });
    await audit(tx, auth, status === "ACTIVE" ? "plan.activated" : "plan.deactivated", plan, meta);
    return toOwnPlan(plan);
  });
}

/**
 * Planos à venda no perfil público: só de criador visível, ativo e com identidade
 * verificada (só ele pode receber, §15.1). Sem isso, a lista vem vazia.
 */
export async function listPublicPlans(deps: PlanDeps, handle: string): Promise<PublicPlan[]> {
  const creator = await deps.prisma.creatorProfile.findFirst({
    where: { handle: handle.toLowerCase(), ...visibleCreatorWhere },
    select: { id: true, status: true, kycApprovedAt: true },
  });
  if (!creator) throw new NotFoundError();
  if (creator.status !== "ACTIVE" || !creator.kycApprovedAt) return [];
  const plans = await deps.prisma.plan.findMany({
    where: { creatorId: creator.id, status: "ACTIVE" },
    include: planInclude,
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
  });
  return plans.map(toPublicPlan);
}
