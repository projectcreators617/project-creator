/**
 * Alertas operacionais (PRODUCT_SPEC §18): o job olha o banco a cada poucos minutos e avisa a
 * equipe por e-mail (ALERT_EMAILS) quando algo passa do limite em `alerts.parameters`.
 * Cada alerta vale uma vez por janela (`OpsAlert.dedupeKey`): rodar de novo não repete.
 * API fora do ar e taxa de 5xx dependem de monitor externo (docs/runbooks).
 */
import type { PrismaClient } from "@pc/db";
import type { PgBoss } from "pg-boss";
import type { Config } from "../../config/env.js";
import { opsAlertMessage } from "../../emails/templates.js";
import { enqueueEmail } from "../../jobs/email.job.js";
import type { DataEncryptor } from "../../shared/security/encryption.js";
import { listFailedJobs } from "../admin-ops/failed-jobs.service.js";
import { getAlertParameters } from "../settings/settings.service.js";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export interface OpsAlertDeps {
  prisma: PrismaClient;
  boss: PgBoss;
  encryptor: DataEncryptor;
  config: Pick<Config, "APP_WEB_URL" | "ALERT_EMAILS">;
  log?: { warn: (obj: object, msg: string) => void };
}

interface Finding {
  kind: string;
  /** Início da janela: um alerta por tipo e janela. */
  bucket: Date;
  count: number;
  threshold: number;
  summary: string;
  hint: string;
}

/** Início da janela que contém `now` (janelas alinhadas, para a chave não depender da hora exata). */
function bucketOf(now: Date, sizeMs: number): Date {
  return new Date(Math.floor(now.getTime() / sizeMs) * sizeMs);
}

async function collectFindings(deps: OpsAlertDeps, now = new Date()): Promise<Finding[]> {
  const { prisma } = deps;
  const p = await getAlertParameters(prisma);
  const windowMs = p.windowMinutes * MINUTE_MS;
  const since = new Date(now.getTime() - windowMs);
  const bucket = bucketOf(now, windowMs);
  const daySince = new Date(now.getTime() - DAY_MS);

  const [rejected, stuck, issues, payouts, chargebacks, critical, failed] = await Promise.all([
    prisma.webhookEvent.count({
      where: { status: "REJECTED", receivedAt: { gte: since, lte: now } },
    }),
    prisma.webhookEvent.count({
      where: {
        status: "RECEIVED",
        receivedAt: { lt: new Date(now.getTime() - p.webhookStuckMinutes * MINUTE_MS) },
      },
    }),
    prisma.reconciliationIssue.count({
      where: { status: "OPEN", createdAt: { gte: since, lte: now } },
    }),
    prisma.payout.count({ where: { status: "FAILED", failedAt: { gte: since, lte: now } } }),
    prisma.chargeback.count({ where: { createdAt: { gte: daySince, lte: now } } }),
    prisma.report.count({ where: { priority: 1, createdAt: { gte: since, lte: now } } }),
    listFailedJobs(deps.boss).then(
      ({ items }) =>
        items.filter(
          (job) =>
            job.failedAt !== null &&
            new Date(job.failedAt) >= since &&
            new Date(job.failedAt) <= now,
        ).length,
    ),
  ]);

  const findings: Finding[] = [];
  const add = (finding: Finding) => {
    if (finding.count >= finding.threshold) findings.push(finding);
  };
  add({
    kind: "webhook_rejected",
    bucket,
    count: rejected,
    threshold: p.webhookRejected,
    summary: `${rejected} avisos de pagamento recusados por assinatura inválida`,
    hint: "Runbook: webhook parado (segredo divergente).",
  });
  add({
    kind: "webhook_stuck",
    bucket,
    count: stuck,
    threshold: 1,
    summary: `${stuck} avisos de pagamento parados há mais de ${p.webhookStuckMinutes} minutos`,
    hint: "Runbook: webhook parado (worker).",
  });
  add({
    kind: "failed_jobs",
    bucket,
    count: failed,
    threshold: p.failedJobs,
    summary: `${failed} jobs falharam de vez na última janela`,
    hint: "Administração → Jobs com falha.",
  });
  add({
    kind: "reconciliation_issues",
    bucket,
    count: issues,
    threshold: p.reconciliationIssues,
    summary: `${issues} divergências ou alertas novos na conciliação`,
    hint: "Administração → Financeiro → Divergências.",
  });
  add({
    kind: "payout_failed",
    bucket,
    count: payouts,
    threshold: p.payoutFailures,
    summary: `${payouts} repasses com falha`,
    hint: "Administração → Financeiro → Repasses.",
  });
  add({
    kind: "chargebacks",
    bucket: bucketOf(now, DAY_MS),
    count: chargebacks,
    threshold: p.chargebacks,
    summary: `${chargebacks} contestações no cartão nas últimas 24 horas`,
    hint: "Administração → Financeiro.",
  });
  add({
    kind: "critical_reports",
    bucket,
    count: critical,
    threshold: p.criticalReports,
    summary: `${critical} denúncias de prioridade crítica na última janela`,
    hint: "Administração → Denúncias. Runbook: conteúdo ilegal detectado.",
  });
  return findings;
}

/** Job: grava e envia os alertas novos. Devolve os tipos disparados agora. */
export async function runOpsAlerts(deps: OpsAlertDeps, now = new Date()): Promise<string[]> {
  const findings = await collectFindings(deps, now);
  const sent: string[] = [];
  const panelUrl = new URL("/admin", deps.config.APP_WEB_URL).toString();
  for (const finding of findings) {
    const dedupeKey = `${finding.kind}:${finding.bucket.toISOString()}`;
    const created = await deps.prisma.$transaction(async (tx) => {
      const { count } = await tx.opsAlert.createMany({
        data: [
          {
            kind: finding.kind,
            dedupeKey,
            summary: finding.summary,
            details: { count: finding.count, threshold: finding.threshold },
          },
        ],
        skipDuplicates: true,
      });
      if (count === 0) return false;
      for (const to of deps.config.ALERT_EMAILS) {
        await enqueueEmail(
          deps,
          opsAlertMessage({ to, summary: finding.summary, lines: [finding.hint], panelUrl }),
          { tx },
        );
      }
      return true;
    });
    if (!created) continue;
    sent.push(finding.kind);
    deps.log?.warn(
      { alert: finding.kind, count: finding.count, threshold: finding.threshold },
      "alerta operacional",
    );
  }
  return sent;
}
