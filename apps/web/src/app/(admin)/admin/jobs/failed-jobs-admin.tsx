"use client";

/** Jobs com falha (§4.4, ADR 0031): toda a administração vê; super administrador repete. */
import { useState } from "react";
import type { FailedJob, FailedJobsResponse } from "@pc/contracts";
import { AdminOnly, useAdminPermission } from "@/components/admin-only";
import { Button } from "@/components/ds/button";
import { Table, type Column } from "@/components/ds/data";
import { Alert, EmptyState, ErrorState, LoadingRegion, Skeleton } from "@/components/ds/display";
import { useToast } from "@/components/ds/toast";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.admin.jobs;
const loadJobs = () => api<FailedJobsResponse>("/admin/jobs/failed");

export function FailedJobsAdmin() {
  return (
    <AdminOnly>
      <JobsBody />
    </AdminOnly>
  );
}

function JobsBody() {
  const toast = useToast();
  const canRetry = useAdminPermission("settings.manage");
  const { data, failed, reload } = useLoader(loadJobs);
  const [busy, setBusy] = useState<string | null>(null);

  async function retry(job: FailedJob) {
    setBusy(job.id);
    try {
      const result = await api<{ retried: boolean }>(`/admin/jobs/${job.id}/retry`, {
        body: { queue: job.queue },
      });
      toast.show({
        tone: result.retried ? "success" : "error",
        title: result.retried ? t.retried : t.notRetried,
      });
      reload();
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }

  const columns: Column<FailedJob>[] = [
    { key: "queue", header: t.queue, cell: (job) => <code>{job.queue}</code> },
    { key: "attempts", header: t.attempts, cell: (job) => job.attempts, align: "end" },
    {
      key: "failedAt",
      header: t.failedAt,
      cell: (job) => formatDateTime(job.failedAt ?? job.createdAt),
    },
    { key: "error", header: t.error, cell: (job) => job.error ?? t.noError },
  ];
  if (canRetry) {
    columns.push({
      key: "retry",
      header: t.retry,
      cell: (job) => (
        <Button
          variant="secondary"
          size="sm"
          loading={busy === job.id}
          disabled={busy !== null}
          aria-label={t.retryLabel(job.queue)}
          onClick={() => void retry(job)}
        >
          {t.retry}
        </Button>
      ),
    });
  }

  return (
    <div className="flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-title-md font-bold">{t.title}</h1>
        <p className="text-text-muted">{t.lead}</p>
      </div>
      {canRetry ? null : <Alert kind="info">{t.superAdminOnly}</Alert>}
      {failed ? (
        <ErrorState
          title={t.loadError}
          action={
            <Button variant="secondary" onClick={reload}>
              {MESSAGES.common.retry}
            </Button>
          }
        />
      ) : !data ? (
        <LoadingRegion>
          <Skeleton className="h-40 w-full rounded-lg" />
        </LoadingRegion>
      ) : (
        <Table
          caption={{ text: t.tableCaption }}
          rowKey={(job) => job.id}
          rows={data.items}
          columns={columns}
          empty={<EmptyState title={t.empty} />}
        />
      )}
    </div>
  );
}
