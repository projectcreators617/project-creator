"use client";

/**
 * Fila de denúncias para a equipe (§15.2), só leitura nesta fase: as ações de moderação
 * (ocultar, remover, advertir, suspender) chegam na Fase 4.
 */
import Link from "next/link";
import { useCallback, useState } from "react";
import type { AdminReportsResponse, ReportStatus } from "@pc/contracts";
import { AdminOnly } from "@/components/admin-only";
import { Button } from "@/components/ds/button";
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  Skeleton,
} from "@/components/ds/display";
import { FormField, Select } from "@/components/ds/form";
import { REPORT_STATUS_TONE } from "@/components/engagement/report-status";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.admin.reports;
const tr = MESSAGES.engagement.reports;
const STATUSES: ReportStatus[] = ["OPEN", "IN_REVIEW", "RESOLVED", "DISMISSED"];

export function ReportsQueue() {
  return (
    <AdminOnly>
      <Queue />
    </AdminOnly>
  );
}

function Queue() {
  const [status, setStatus] = useState<ReportStatus>("OPEN");
  const load = useCallback(
    () => api<AdminReportsResponse>(`/admin/reports?status=${status}`),
    [status],
  );
  const { data, failed, loading, reload } = useLoader(load);

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-title-md font-bold">{t.title}</h1>
        <FormField id="adm-report-status" label={t.filter} className="w-48">
          {(control) => (
            <Select
              {...control}
              value={status}
              onChange={(event) => setStatus(event.target.value as ReportStatus)}
            >
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {tr.status[value]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
      </div>
      <Alert kind="info">{t.readOnly}</Alert>
      {failed ? (
        <ErrorState
          title={t.loadError}
          action={
            <Button variant="secondary" onClick={reload}>
              {MESSAGES.common.retry}
            </Button>
          }
        />
      ) : !data || loading ? (
        <LoadingRegion>
          <Skeleton className="h-40 w-full rounded-lg" />
        </LoadingRegion>
      ) : data.reports.length === 0 ? (
        <EmptyState title={t.empty} />
      ) : (
        <ul className="flex flex-col gap-3">
          {data.reports.map((report) => (
            <li key={report.id}>
              <Card className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    tone={
                      report.priority <= 2 ? "error" : report.priority <= 3 ? "warning" : "neutral"
                    }
                  >
                    {t.priority(report.priority)}
                  </Badge>
                  <Badge tone={REPORT_STATUS_TONE[report.status]}>{tr.status[report.status]}</Badge>
                  <span className="font-semibold tabular-nums">{report.protocol}</span>
                  <span className="text-sm text-text-muted">
                    {formatDateTime(report.createdAt)}
                  </span>
                </div>
                <p className="font-semibold">{tr.categories[report.category].label}</p>
                <p>
                  {report.post
                    ? tr.targetPost(report.post.title ?? tr.untitled, report.creator.publicName)
                    : tr.targetProfile(report.creator.publicName, report.creator.handle)}{" "}
                  <Link
                    href={`/@${report.creator.handle}`}
                    className="font-semibold text-brand underline underline-offset-2"
                  >
                    {t.openProfile}
                  </Link>
                </p>
                <blockquote className="rounded-md border-l-4 border-border-strong bg-surface-muted px-3 py-2 whitespace-pre-wrap">
                  {report.description}
                </blockquote>
                <p className="text-sm text-text-muted">{t.reporter[report.reporterKind]}</p>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
