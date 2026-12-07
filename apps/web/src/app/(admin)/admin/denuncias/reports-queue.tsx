"use client";

/**
 * Fila de denúncias (§15.2, ADR 0030): toda a administração consulta; moderação e super
 * administrador decidem (descartar, retirar o post, advertir) com motivo. Suspender ou banir
 * a conta fica em Usuários (ADR 0029). A API confere a permissão de novo.
 */
import Link from "next/link";
import { useCallback, useState } from "react";
import {
  moderationActionSchema,
  type AdminReport,
  type AdminReportsResponse,
  type ModerationAction,
  type ReportDecisionResponse,
  type ReportStatus,
} from "@pc/contracts";
import { AdminOnly, useAdminPermission } from "@/components/admin-only";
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
import { Modal } from "@/components/ds/dialog";
import { Checkbox, FormField, Select, Textarea } from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { REPORT_STATUS_TONE } from "@/components/engagement/report-status";
import { api, errorMessage } from "@/lib/api";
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
  const canDecide = useAdminPermission("moderation.act");
  const [deciding, setDeciding] = useState<AdminReport | null>(null);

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
      <p className="text-text-muted">{t.lead}</p>
      {canDecide ? null : <Alert kind="info">{t.moderatorOnly}</Alert>}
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
                <p className="text-sm text-text-muted">
                  {t.reporter[report.reporterKind]} {t.warnings(report.creatorWarnings)}.
                </p>
                {report.postPeople ? (
                  <p className="text-sm text-text-muted">
                    {report.postPeople.people === "NO_OTHERS"
                      ? t.postPeopleNone
                      : report.postPeople.participants.length === 0
                        ? t.postPeopleMissing
                        : t.postPeople(
                            report.postPeople.participants
                              .map(({ name, revoked }) =>
                                revoked ? `${name} (${t.participantRevoked})` : name,
                              )
                              .join(", "),
                          )}
                  </p>
                ) : null}
                {report.decision ? (
                  <p className="text-sm">
                    <span className="font-semibold">
                      {t.decidedBy(
                        t.actions[report.decision.action],
                        report.decision.decidedBy ?? t.someone,
                        formatDateTime(report.decision.decidedAt),
                      )}
                    </span>{" "}
                    {report.decision.note}
                  </p>
                ) : canDecide ? (
                  <div>
                    <Button onClick={() => setDeciding(report)}>{t.decide}</Button>
                  </div>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
      <DecisionDialog
        key={deciding?.id ?? "none"}
        report={deciding}
        onClose={() => setDeciding(null)}
        onDone={() => {
          setDeciding(null);
          reload();
        }}
      />
    </div>
  );
}

function DecisionDialog({
  report,
  onClose,
  onDone,
}: {
  report: AdminReport | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const actions = moderationActionSchema.options.filter(
    (action) => action !== "REMOVE_POST" || report?.post,
  );
  const [action, setAction] = useState<ModerationAction>("DISMISS");
  const [warn, setWarn] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!report) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<ReportDecisionResponse>(`/admin/reports/${report.id}/decision`, {
        body: { action, warn: action === "REMOVE_POST" && warn, note },
      });
      const details = [
        result.alsoResolved > 0 ? t.alsoResolved(result.alsoResolved) : null,
        result.warningLimitReached ? t.limitReached(result.creatorWarnings) : null,
      ].filter(Boolean);
      toast.show({
        tone: "success",
        title: t.decided,
        ...(details.length ? { description: details.join(" ") } : {}),
      });
      onDone();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={report !== null}
      onClose={onClose}
      title={report ? t.decisionTitle(report.protocol) : t.decide}
      busy={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t.cancel}
          </Button>
          <Button
            variant={action === "DISMISS" ? "primary" : "danger"}
            loading={busy}
            disabled={note.trim().length < 10}
            onClick={() => void submit()}
          >
            {t.confirm}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error ? <Alert kind="error">{error}</Alert> : null}
        <FormField id="adm-decision-action" label={t.action}>
          {(control) => (
            <Select
              {...control}
              value={action}
              onChange={(event) => setAction(event.target.value as ModerationAction)}
            >
              {actions.map((value) => (
                <option key={value} value={value}>
                  {t.actions[value]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
        {action === "REMOVE_POST" ? (
          <Checkbox
            id="adm-decision-warn"
            label={t.alsoWarn}
            checked={warn}
            onChange={(event) => setWarn(event.target.checked)}
          />
        ) : null}
        <FormField id="adm-decision-note" label={t.note} hint={t.noteHint} required>
          {(control) => (
            <Textarea
              {...control}
              rows={4}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          )}
        </FormField>
      </div>
    </Modal>
  );
}
