/**
 * Cópia dos dados do titular (PRODUCT_SPEC §14, LGPD art. 18): pedido pelo painel, gerada por
 * job em JSON (completo) e texto (leitura humana), entregue por link temporário e apagada
 * quando o prazo vence. Fica de fora o que é segredo (hash de senha, tokens, 2FA) e o que é
 * de outras pessoas.
 */
import type { DataExport, DataExportFile, DataExportList } from "@pc/contracts";
import type { PrismaClient } from "@pc/db";
import type { PgBoss } from "pg-boss";
import type { Config } from "../../config/env.js";
import { dataExportReadyMessage } from "../../emails/templates.js";
import { enqueueEmail } from "../../jobs/email.job.js";
import type { StorageProvider } from "../../providers/storage/index.js";
import type { Db, RequestMeta } from "../../shared/db.js";
import { addHours, formatDateTimeSaoPaulo } from "../../shared/dates.js";
import { ConflictError, NotFoundError } from "../../shared/errors.js";
import type { DataEncryptor } from "../../shared/security/encryption.js";
import { recordAudit } from "../audit/audit.service.js";
import { getPrivacyParameters } from "../settings/settings.service.js";

/** Link de download curto: o titular baixa na hora, pelo painel. */
const DOWNLOAD_URL_SECONDS = 5 * 60;
/** Pedidos mostrados no painel. */
const LIST_LIMIT = 5;
/** Pedidos gerados por rodada do job. */
const BATCH = 10;

interface ExportRow {
  id: string;
  status: "PENDING" | "READY" | "FAILED" | "EXPIRED";
  createdAt: Date;
  completedAt: Date | null;
  expiresAt: Date | null;
}

function toDto(row: ExportRow): DataExport {
  return {
    id: row.id,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
  };
}

export async function listDataExports(
  db: Db,
  userId: string,
  now = new Date(),
): Promise<DataExportList> {
  const rows = await db.dataExport.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: LIST_LIMIT,
  });
  const { exportCooldownHours } = await getPrivacyParameters(db);
  const last = rows[0];
  const next = last ? addHours(last.createdAt, exportCooldownHours) : null;
  return {
    exports: rows.map(toDto),
    nextRequestAt: next && next > now ? next.toISOString() : null,
  };
}

export async function requestDataExport(
  prisma: PrismaClient,
  userId: string,
  meta: RequestMeta,
  now = new Date(),
): Promise<DataExportList> {
  await prisma.$transaction(async (tx) => {
    // Um pedido por vez por pessoa, mesmo com dois cliques simultâneos.
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
    const { exportCooldownHours } = await getPrivacyParameters(tx);
    const last = await tx.dataExport.findFirst({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
    if (last && addHours(last.createdAt, exportCooldownHours) > now) {
      throw new ConflictError(
        `Você já pediu uma cópia recentemente. Um novo pedido pode ser feito a partir de ${formatDateTimeSaoPaulo(addHours(last.createdAt, exportCooldownHours))}.`,
      );
    }
    const created = await tx.dataExport.create({ data: { userId } });
    await recordAudit(
      tx,
      {
        action: "privacy.export.requested",
        actorType: "USER",
        actorUserId: userId,
        resourceType: "DataExport",
        resourceId: created.id,
      },
      meta,
    );
  });
  return listDataExports(prisma, userId, now);
}

/** URL assinada curta para um dos arquivos de um pedido pronto do próprio titular. */
export async function dataExportDownloadUrl(
  deps: { prisma: PrismaClient; storage: StorageProvider },
  userId: string,
  id: string,
  file: DataExportFile,
  meta: RequestMeta,
  now = new Date(),
): Promise<string> {
  const row = await deps.prisma.dataExport.findFirst({ where: { id, userId } });
  if (!row) throw new NotFoundError();
  const key = file === "json" ? row.jsonKey : row.textKey;
  if (row.status !== "READY" || !key || !row.expiresAt || row.expiresAt <= now) {
    throw new ConflictError("Esta cópia não está disponível. Peça uma nova.");
  }
  const url = await deps.storage.createReadUrl({
    bucket: "PRIVATE",
    key,
    expiresInSeconds: DOWNLOAD_URL_SECONDS,
  });
  await recordAudit(
    deps.prisma,
    {
      action: "privacy.export.downloaded",
      actorType: "USER",
      actorUserId: userId,
      resourceType: "DataExport",
      resourceId: id,
      after: { file },
    },
    meta,
  );
  return url;
}

/** Tudo o que a plataforma guarda sobre a pessoa e que pode ser entregue a ela. */
export async function collectUserData(db: Db, userId: string) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      displayName: true,
      birthDate: true,
      emailVerifiedAt: true,
      role: true,
      status: true,
      createdAt: true,
      passwordChangedAt: true,
      twoFactorSecret: { select: { confirmedAt: true } },
    },
  });
  const [consents, sessions, favorites, notifications, reports, applications, subscriptions] =
    await Promise.all([
      db.consentRecord.findMany({
        where: { userId },
        select: { kind: true, version: true, acceptedAt: true, ipAddress: true, userAgent: true },
        orderBy: { acceptedAt: "asc" },
      }),
      db.session.findMany({
        where: { userId },
        select: {
          createdAt: true,
          lastSeenAt: true,
          expiresAt: true,
          revokedAt: true,
          ipAddress: true,
          userAgent: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      db.favorite.findMany({
        where: { userId },
        select: { createdAt: true, creator: { select: { handle: true, publicName: true } } },
      }),
      db.notification.findMany({
        where: { userId },
        select: { type: true, title: true, body: true, readAt: true, createdAt: true },
        orderBy: { createdAt: "desc" },
      }),
      db.report.findMany({
        where: { reporterUserId: userId },
        select: {
          protocol: true,
          targetType: true,
          category: true,
          description: true,
          status: true,
          createdAt: true,
          resolvedAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      db.creatorApplication.findMany({
        where: { userId },
        select: {
          desiredHandle: true,
          pitch: true,
          links: true,
          categorySlugs: true,
          status: true,
          decisionReason: true,
          createdAt: true,
          reviewedAt: true,
        },
      }),
      db.subscription.findMany({
        where: { subscriberUserId: userId },
        select: {
          status: true,
          amountCents: true,
          currency: true,
          interval: true,
          method: true,
          isTest: true,
          currentPeriodStart: true,
          currentPeriodEnd: true,
          activatedAt: true,
          canceledAt: true,
          endedAt: true,
          createdAt: true,
          creator: { select: { handle: true } },
          plan: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);
  const payments = await db.payment.findMany({
    where: { payerUserId: userId },
    select: {
      type: true,
      method: true,
      status: true,
      amountCents: true,
      currency: true,
      isTest: true,
      confirmedAt: true,
      refundedAt: true,
      createdAt: true,
      refund: { select: { status: true, amountCents: true, reason: true, completedAt: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const profile = await db.creatorProfile.findUnique({
    where: { userId },
    select: {
      id: true,
      handle: true,
      publicName: true,
      bio: true,
      links: true,
      status: true,
      kycApprovedAt: true,
      createdAt: true,
    },
  });
  const creator = profile
    ? await (async () => {
        const where = { creatorId: profile.id };
        const [posts, plans, payoutAccounts, payouts, kyc, warnings] = await Promise.all([
          db.post.findMany({
            where,
            select: {
              status: true,
              visibility: true,
              title: true,
              bodySource: true,
              previewTitle: true,
              previewText: true,
              scheduledAt: true,
              publishedAt: true,
              deletedAt: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
          }),
          db.plan.findMany({
            where,
            select: {
              name: true,
              description: true,
              benefits: true,
              status: true,
              createdAt: true,
            },
          }),
          // Só a versão mascarada: o documento e a chave Pix completos ficam cifrados.
          db.payoutAccount.findMany({
            where,
            select: {
              personType: true,
              holderName: true,
              documentMasked: true,
              pixKeyType: true,
              pixKeyMasked: true,
              createdAt: true,
              replacedAt: true,
            },
          }),
          db.payout.findMany({
            where,
            select: {
              amountCents: true,
              currency: true,
              status: true,
              isTest: true,
              rejectionReason: true,
              paidAt: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
          }),
          db.kycVerification.findMany({
            where,
            select: { status: true, rejectionReason: true, decidedAt: true, createdAt: true },
          }),
          db.creatorWarning.findMany({
            where,
            select: { reason: true, createdAt: true },
          }),
        ]);
        const { handle, publicName, bio, links, status, kycApprovedAt, createdAt } = profile;
        return {
          profile: { handle, publicName, bio, links, status, kycApprovedAt, createdAt },
          posts,
          plans,
          payoutAccounts,
          payouts,
          kyc,
          warnings,
        };
      })()
    : null;

  const { twoFactorSecret, ...account } = user;
  return {
    account: { ...account, twoFactorEnabled: Boolean(twoFactorSecret?.confirmedAt) },
    consents,
    sessions,
    favorites: favorites.map((f) => ({ ...f.creator, favoritedAt: f.createdAt })),
    notifications,
    reports,
    creatorApplications: applications,
    subscriptions: subscriptions.map(({ creator: c, plan, ...rest }) => ({
      ...rest,
      creatorHandle: c.handle,
      planName: plan.name,
    })),
    payments,
    creator,
  };
}

export type UserData = Awaited<ReturnType<typeof collectUserData>>;

function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (value instanceof Date) return formatDateTimeSaoPaulo(value);
  if (typeof value === "boolean") return value ? "sim" : "não";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function section(title: string, rows: Record<string, unknown>[]): string[] {
  const lines = [`## ${title} (${rows.length})`, ""];
  if (rows.length === 0) return [...lines, "Nada registrado.", ""];
  for (const row of rows) {
    for (const [key, value] of Object.entries(row)) lines.push(`- ${key}: ${show(value)}`);
    lines.push("");
  }
  return lines;
}

/** Resumo em texto simples, para leitura humana (o JSON é o completo). */
export function renderDataText(data: UserData, brandName: string, generatedAt: Date): string {
  const lines = [
    `# Seus dados em ${brandName}`,
    "",
    `Gerado em ${formatDateTimeSaoPaulo(generatedAt)}. O arquivo JSON tem as mesmas informações em formato completo.`,
    "Senha, códigos de verificação e dados de recebimento completos não aparecem aqui por segurança.",
    "",
    ...section("Conta", [data.account]),
    ...section("Aceites de termos e políticas", data.consents),
    ...section("Sessões e acessos", data.sessions),
    ...section("Assinaturas", data.subscriptions),
    ...section("Pagamentos", data.payments),
    ...section("Criadores favoritos", data.favorites),
    ...section("Denúncias feitas por você", data.reports),
    ...section("Candidaturas a criador", data.creatorApplications),
    ...section("Notificações", data.notifications),
  ];
  if (data.creator) {
    lines.push(
      ...section("Perfil de criador", [data.creator.profile]),
      ...section("Posts", data.creator.posts),
      ...section("Planos", data.creator.plans),
      ...section("Dados de recebimento (mascarados)", data.creator.payoutAccounts),
      ...section("Repasses", data.creator.payouts),
      ...section("Verificação de identidade", data.creator.kyc),
      ...section("Advertências", data.creator.warnings),
    );
  }
  return lines.join("\n");
}

export interface DataExportJobDeps {
  prisma: PrismaClient;
  storage: StorageProvider;
  boss: PgBoss;
  encryptor: DataEncryptor;
  config: Pick<Config, "APP_WEB_URL">;
  brandName: string;
  log?: { error: (obj: object, msg: string) => void };
}

/** Gera os pedidos pendentes e apaga os vencidos. Devolve quantos foram gerados. */
export async function processDataExports(deps: DataExportJobDeps, now = new Date()) {
  const { prisma, storage } = deps;
  const { exportRetentionDays } = await getPrivacyParameters(prisma);
  let generated = 0;

  const pending = await prisma.dataExport.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: BATCH,
    include: { user: { select: { email: true, displayName: true } } },
  });
  for (const row of pending) {
    const base = `exports/${row.userId}/${row.id}`;
    const jsonKey = `${base}.json`;
    const textKey = `${base}.txt`;
    try {
      const data = await collectUserData(prisma, row.userId);
      await storage.write(
        "PRIVATE",
        jsonKey,
        Buffer.from(JSON.stringify({ generatedAt: now.toISOString(), ...data }, null, 2)),
        "application/json",
      );
      await storage.write(
        "PRIVATE",
        textKey,
        Buffer.from(renderDataText(data, deps.brandName, now)),
        "text/plain; charset=utf-8",
      );
      const expiresAt = addHours(now, exportRetentionDays * 24);
      await prisma.$transaction(async (tx) => {
        const updated = await tx.dataExport.updateMany({
          where: { id: row.id, status: "PENDING" },
          data: { status: "READY", jsonKey, textKey, completedAt: now, expiresAt },
        });
        if (updated.count === 0) return;
        await enqueueEmail(
          deps,
          dataExportReadyMessage({
            to: row.user.email,
            displayName: row.user.displayName,
            expiresAt,
            panelUrl: new URL("/conta/privacidade", deps.config.APP_WEB_URL).toString(),
          }),
          { tx },
        );
      });
      generated += 1;
    } catch (error) {
      deps.log?.error({ err: error, exportId: row.id }, "falha ao gerar cópia dos dados");
      await storage.delete("PRIVATE", jsonKey);
      await storage.delete("PRIVATE", textKey);
      await prisma.dataExport.updateMany({
        where: { id: row.id, status: "PENDING" },
        data: { status: "FAILED", completedAt: now },
      });
    }
  }

  const expired = await prisma.dataExport.findMany({
    where: { status: "READY", expiresAt: { lte: now } },
    take: 100,
  });
  for (const row of expired) {
    if (row.jsonKey) await storage.delete("PRIVATE", row.jsonKey);
    if (row.textKey) await storage.delete("PRIVATE", row.textKey);
    await prisma.dataExport.update({
      where: { id: row.id },
      data: { status: "EXPIRED", jsonKey: null, textKey: null },
    });
  }
  return generated;
}
