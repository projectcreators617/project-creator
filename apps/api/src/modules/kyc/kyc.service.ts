/**
 * Verificação de identidade do criador (§15.1, D66). O resultado vem do provedor (no
 * provedor real, por webhook); aqui ele é aplicado numa transação com auditoria e e-mail.
 * Aprovada: libera conteúdo exclusivo e tira o perfil de "em configuração" (ACTIVE), que
 * passa a aparecer na descoberta (§8: KYC pendente não aparece).
 */
import { randomUUID } from "node:crypto";
import type { KycStatusResponse } from "@pc/contracts";
import { kycApprovedMessage, kycRejectedMessage } from "../../emails/templates.js";
import { enqueueEmail } from "../../jobs/email.job.js";
import type { KycProvider } from "../../providers/kyc/kyc-provider.js";
import type { Db, RequestMeta } from "../../shared/db.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../shared/errors.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { isUniqueViolation } from "../auth/auth.service.js";
import { recordAudit } from "../audit/audit.service.js";
import { notify } from "../notifications/notifications.service.js";
import type { CreatorDeps } from "../creators/creators.service.js";

export interface KycDeps extends CreatorDeps {
  kyc: KycProvider;
}

/** Motivo usado pelo simulador: deixa claro que nada real foi analisado. */
export const SANDBOX_REJECTION_REASON =
  "Simulação de recusa (ambiente de teste): nenhum documento real foi analisado.";

async function requireCreator(db: Db, userId: string) {
  const creator = await db.creatorProfile.findUnique({
    where: { userId },
    select: { id: true, status: true },
  });
  if (!creator) throw new ForbiddenError();
  if (creator.status === "SUSPENDED" || creator.status === "CLOSED") {
    throw new ForbiddenError("account_unavailable");
  }
  return creator;
}

function latest(db: Db, creatorId: string) {
  return db.kycVerification.findFirst({
    where: { creatorId },
    orderBy: { createdAt: "desc" },
  });
}

export async function getKycStatus(deps: KycDeps, auth: AuthContext): Promise<KycStatusResponse> {
  const creator = await requireCreator(deps.prisma, auth.userId);
  const verification = await latest(deps.prisma, creator.id);
  return {
    state: verification?.status ?? "NONE",
    rejectionReason: verification?.rejectionReason ?? null,
    startedAt: verification?.createdAt.toISOString() ?? null,
    decidedAt: verification?.decidedAt?.toISOString() ?? null,
    // O sandbox não tem página externa; o provedor real entra na Fase 6.
    nextUrl: null,
    sandbox: deps.kyc.sandbox,
  };
}

export async function startKyc(
  deps: KycDeps,
  auth: AuthContext,
  meta: RequestMeta,
): Promise<KycStatusResponse> {
  const creator = await requireCreator(deps.prisma, auth.userId);
  const current = await latest(deps.prisma, creator.id);
  if (current?.status === "APPROVED") {
    throw new ConflictError("Sua identidade já está verificada.");
  }
  // Já em andamento: devolve a situação (clique repetido, outra aba).
  if (current?.status === "PENDING") return getKycStatus(deps, auth);

  const id = randomUUID();
  const started = await deps.kyc.startVerification({ verificationId: id });
  try {
    await deps.prisma.$transaction(async (tx) => {
      await tx.kycVerification.create({
        data: {
          id,
          creatorId: creator.id,
          provider: deps.kyc.name,
          providerReference: started.reference,
        },
      });
      await recordAudit(
        tx,
        {
          action: "kyc.started",
          actorType: "USER",
          actorUserId: auth.userId,
          resourceType: "KycVerification",
          resourceId: id,
          after: { provider: deps.kyc.name },
        },
        meta,
      );
    });
  } catch (error) {
    // Outra requisição criou a verificação em andamento ao mesmo tempo (índice único).
    if (!isUniqueViolation(error)) throw error;
  }
  const status = await getKycStatus(deps, auth);
  return { ...status, nextUrl: status.state === "PENDING" ? started.nextUrl : null };
}

/**
 * Aplica o resultado enviado pelo provedor. Idempotente: resultado repetido ou de
 * verificação já decidida não muda nada.
 */
export async function applyKycDecision(
  deps: KycDeps,
  input: {
    provider: string;
    reference: string;
    decision: "APPROVED" | "REJECTED";
    reason: string | null;
  },
): Promise<"APPLIED" | "IGNORED"> {
  return deps.prisma.$transaction(async (tx) => {
    const verification = await tx.kycVerification.findUnique({
      where: {
        provider_providerReference: {
          provider: input.provider,
          providerReference: input.reference,
        },
      },
      include: { creator: { include: { user: true } } },
    });
    if (!verification) throw new NotFoundError();
    // Só uma decisão vale (corrida entre entregas repetidas do provedor).
    const decided = await tx.kycVerification.updateMany({
      where: { id: verification.id, status: "PENDING" },
      data: {
        status: input.decision,
        decidedAt: new Date(),
        rejectionReason: input.decision === "REJECTED" ? (input.reason ?? "Não informado.") : null,
      },
    });
    if (decided.count === 0) return "IGNORED";

    const { creator } = verification;
    if (input.decision === "APPROVED") {
      await tx.creatorProfile.update({
        where: { id: creator.id },
        data: { kycApprovedAt: new Date() },
      });
      // Em configuração → ativo. Suspenso ou encerrado continua como está.
      await tx.creatorProfile.updateMany({
        where: { id: creator.id, status: "ONBOARDING" },
        data: { status: "ACTIVE" },
      });
    }
    await recordAudit(tx, {
      action: input.decision === "APPROVED" ? "kyc.approved" : "kyc.rejected",
      actorType: "SYSTEM",
      resourceType: "KycVerification",
      resourceId: verification.id,
      after: { provider: input.provider },
    });
    await notify(
      tx,
      input.decision === "APPROVED"
        ? {
            userId: creator.userId,
            type: "KYC_APPROVED",
            title: "Identidade verificada",
            body: "Você já pode publicar conteúdo exclusivo, e seu perfil aparece na busca.",
            link: "/criador",
          }
        : {
            userId: creator.userId,
            type: "KYC_REJECTED",
            title: "Verificação de identidade não aprovada",
            body: `Motivo: ${input.reason ?? "Não informado."} Você pode tentar de novo.`,
            link: "/criador/verificacao",
          },
    );
    const panel = (path: string) => new URL(path, deps.config.APP_WEB_URL).toString();
    await enqueueEmail(
      deps,
      input.decision === "APPROVED"
        ? kycApprovedMessage({
            to: creator.user.email,
            displayName: creator.user.displayName,
            panelUrl: panel("/criador"),
          })
        : kycRejectedMessage({
            to: creator.user.email,
            displayName: creator.user.displayName,
            reason: input.reason ?? "Não informado.",
            verificationUrl: panel("/criador/verificacao"),
          }),
      { tx },
    );
    return "APPLIED";
  });
}

/**
 * Só no sandbox: o próprio criador escolhe o resultado, simulando a resposta do provedor.
 * Fora do sandbox a rota não existe (404).
 */
export async function decideSandboxKyc(
  deps: KycDeps,
  auth: AuthContext,
  decision: "APPROVED" | "REJECTED",
): Promise<KycStatusResponse> {
  if (!deps.kyc.sandbox) throw new NotFoundError();
  const creator = await requireCreator(deps.prisma, auth.userId);
  const current = await latest(deps.prisma, creator.id);
  if (!current || current.status !== "PENDING") {
    throw new ConflictError("Inicie uma verificação antes de simular o resultado.");
  }
  await applyKycDecision(deps, {
    provider: current.provider,
    reference: current.providerReference,
    decision,
    reason: decision === "REJECTED" ? SANDBOX_REJECTION_REASON : null,
  });
  return getKycStatus(deps, auth);
}
