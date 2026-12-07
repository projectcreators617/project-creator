"use client";

import { useCallback, useState } from "react";
import type { AdminApplication, Category, CreatorApplicationStatus } from "@pc/contracts";
import { AdminOnly, useAdminPermission } from "@/components/admin-only";
import { Button } from "@/components/ds/button";
import { Modal } from "@/components/ds/dialog";
import {
  Alert,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  Skeleton,
} from "@/components/ds/display";
import { FormField, Select, Textarea } from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.admin.applications;
const STATUSES: CreatorApplicationStatus[] = ["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"];

export function ApplicationsQueue() {
  return (
    <AdminOnly>
      <Queue />
    </AdminOnly>
  );
}

function Queue() {
  const toast = useToast();
  const canReview = useAdminPermission("creators.review");
  const [status, setStatus] = useState<CreatorApplicationStatus>("PENDING");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<AdminApplication | null>(null);

  const fetcher = useCallback(async () => {
    const [list, cats] = await Promise.all([
      api<{ applications: AdminApplication[] }>(`/admin/creator-applications?status=${status}`),
      api<{ categories: Category[] }>("/categories"),
    ]);
    return {
      items: list.applications,
      categories: new Map(cats.categories.map((c) => [c.slug, c.name])),
    };
  }, [status]);
  const { data, failed, loading, reload } = useLoader(fetcher);
  const items = loading ? null : (data?.items ?? null);
  const categories = data?.categories ?? new Map<string, string>();

  async function approve(application: AdminApplication) {
    setBusyId(application.id);
    try {
      const result = await api<{ handle: string }>(
        `/admin/creator-applications/${application.id}/approve`,
        { method: "POST" },
      );
      toast.show({ tone: "success", title: t.approved(result.handle) });
      reload();
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-title-md font-bold">{t.title}</h1>
        <FormField id="adm-status" label={t.filter} className="w-48">
          {(control) => (
            <Select
              {...control}
              value={status}
              onChange={(event) => setStatus(event.target.value as CreatorApplicationStatus)}
            >
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {MESSAGES.becomeCreator.status[value]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
      </div>
      {failed ? (
        <ErrorState
          title={MESSAGES.common.unexpected}
          action={
            <Button variant="secondary" onClick={reload}>
              {MESSAGES.common.retry}
            </Button>
          }
        />
      ) : items === null ? (
        <LoadingRegion className="flex flex-col gap-4">
          <Skeleton className="h-40 w-full rounded-lg" />
        </LoadingRegion>
      ) : items.length === 0 ? (
        <EmptyState title={t.empty} />
      ) : (
        <ul className="flex flex-col gap-4">
          {items.map((application) => (
            <li key={application.id}>
              <Card padding="lg" className="flex flex-col gap-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-display text-title-sm font-bold">
                    @{application.desiredHandle}
                  </h2>
                  <span className="text-caption text-text-muted">
                    {t.sentOn} {formatDate(application.createdAt)}
                  </span>
                </div>
                <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[auto_1fr]">
                  <dt className="font-medium text-text-muted">{t.applicant}</dt>
                  <dd>
                    {application.applicant.displayName} ({application.applicant.email})
                  </dd>
                  <dt className="font-medium text-text-muted">{t.categories}</dt>
                  <dd>
                    {application.categorySlugs
                      .map((slug) => categories.get(slug) ?? slug)
                      .join(", ")}
                  </dd>
                  <dt className="font-medium text-text-muted">{t.pitch}</dt>
                  <dd className="whitespace-pre-line">{application.pitch}</dd>
                  {application.links.length > 0 ? (
                    <>
                      <dt className="font-medium text-text-muted">{t.links}</dt>
                      <dd>
                        <ul className="flex flex-col gap-1">
                          {application.links.map((link) => (
                            <li key={link.url}>
                              {link.label}:{" "}
                              <a
                                href={link.url}
                                rel="noopener noreferrer nofollow"
                                target="_blank"
                                className="break-all text-brand underline underline-offset-2"
                              >
                                {link.url}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </dd>
                    </>
                  ) : null}
                  {application.decisionReason ? (
                    <>
                      <dt className="font-medium text-text-muted">
                        {MESSAGES.becomeCreator.reason}
                      </dt>
                      <dd>{application.decisionReason}</dd>
                    </>
                  ) : null}
                </dl>
                {application.status === "PENDING" && canReview ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      loading={busyId === application.id}
                      onClick={() => void approve(application)}
                    >
                      {t.approve}
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busyId !== null}
                      onClick={() => setRejecting(application)}
                    >
                      {t.reject}
                    </Button>
                  </div>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
      <RejectDialog
        key={rejecting?.id ?? "none"}
        application={rejecting}
        onClose={() => setRejecting(null)}
        onDone={() => {
          setRejecting(null);
          toast.show({ tone: "success", title: t.rejected });
          reload();
        }}
      />
    </div>
  );
}

function RejectDialog({
  application,
  onClose,
  onDone,
}: {
  application: AdminApplication | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!application) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/creator-applications/${application.id}/reject`, { body: { reason } });
      onDone();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={application !== null}
      onClose={onClose}
      title={t.rejectTitle}
      busy={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {MESSAGES.common.cancel}
          </Button>
          <Button variant="danger" loading={busy} onClick={() => void submit()}>
            {t.rejectConfirm}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error ? <Alert kind="error">{error}</Alert> : null}
        <FormField id="adm-reject-reason" label={t.rejectReason} required>
          {(control) => (
            <Textarea
              {...control}
              rows={4}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </FormField>
      </div>
    </Modal>
  );
}
