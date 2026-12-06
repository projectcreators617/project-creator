"use client";

import type { MyReportsResponse } from "@pc/contracts";
import { Button } from "@/components/ds/button";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  Skeleton,
} from "@/components/ds/display";
import { REPORT_STATUS_TONE } from "@/components/engagement/report-status";
import { SignedIn } from "@/components/signed-in";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.engagement.reports;

const loadReports = () => api<MyReportsResponse>("/me/reports");

export function MyReportsView() {
  return (
    <SignedIn>
      {() => (
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-title-md font-bold">{t.mineTitle}</h1>
            <p className="text-text-muted">{t.mineLead}</p>
          </div>
          <ReportsList />
        </div>
      )}
    </SignedIn>
  );
}

function ReportsList() {
  const { data, failed, reload } = useLoader(loadReports);
  if (failed) {
    return (
      <ErrorState
        title={t.loadError}
        action={
          <Button variant="secondary" onClick={reload}>
            {MESSAGES.common.retry}
          </Button>
        }
      />
    );
  }
  if (!data) {
    return (
      <LoadingRegion>
        <Skeleton className="h-32 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  if (data.reports.length === 0) return <EmptyState title={t.mineEmpty} />;
  return (
    <ul className="flex flex-col gap-3">
      {data.reports.map((report) => (
        <li key={report.protocol}>
          <Card className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold tabular-nums">{report.protocol}</h2>
              <Badge tone={REPORT_STATUS_TONE[report.status]}>{t.status[report.status]}</Badge>
            </div>
            <p>
              {report.post
                ? t.targetPost(report.post.title ?? t.untitled, report.creator.publicName)
                : t.targetProfile(report.creator.publicName, report.creator.handle)}
            </p>
            <p className="text-sm text-text-muted">
              {t.categories[report.category].label} · {formatDateTime(report.createdAt)}
            </p>
          </Card>
        </li>
      ))}
    </ul>
  );
}
