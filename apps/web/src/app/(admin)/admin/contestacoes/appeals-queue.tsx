"use client";

/**
 * Fila de contestações (§15.2): toda a administração consulta; moderação e super
 * administrador decidem, com nota para o criador. Quem retirou o post não decide
 * (a API e o banco recusam). A API confere a permissão de novo.
 */
import Link from "next/link";
import { useCallback, useState } from "react";
import type {
  AdminAppeal,
  AdminAppealsResponse,
  AppealDecisionInput,
  AppealStatus,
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
  type BadgeTone,
} from "@/components/ds/display";
import { Modal } from "@/components/ds/dialog";
import { FormField, Select, Textarea } from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.admin.appeals;
const STATUSES: AppealStatus[] = ["PENDING", "UPHELD", "REVERSED"];
const TONE: Record<AppealStatus, BadgeTone> = {
  PENDING: "warning",
  UPHELD: "neutral",
  REVERSED: "success",
};
type Decision = AppealDecisionInput["decision"];

export function AppealsQueue() {
  return (
    <AdminOnly>
      <Queue />
    </AdminOnly>
  );
}

function Queue() {
  const [status, setStatus] = useState<AppealStatus>("PENDING");
  const load = useCallback(
    () => api<AdminAppealsResponse>(`/admin/appeals?status=${status}`),
    [status],
  );
  const { data, failed, loading, reload } = useLoader(load);
  const canAct = useAdminPermission("moderation.act");
  const [deciding, setDeciding] = useState<AdminAppeal | null>(null);

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-title-md font-bold">{t.title}</h1>
        <FormField id="adm-appeal-status" label={t.filter} className="w-48">
          {(control) => (
            <Select
              {...control}
              value={status}
              onChange={(event) => setStatus(event.target.value as AppealStatus)}
            >
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {t.status[value]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
      </div>
      <p className="text-text-muted">{t.lead}</p>
      {canAct ? null : <Alert kind="info">{t.moderatorOnly}</Alert>}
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
      ) : data.appeals.length === 0 ? (
        <EmptyState title={t.empty} />
      ) : (
        <ul className="flex flex-col gap-3">
          {data.appeals.map((appeal) => (
            <li key={appeal.id}>
              <Card className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={TONE[appeal.status]}>{t.status[appeal.status]}</Badge>
                  <span className="font-semibold tabular-nums">{appeal.report.protocol}</span>
                  <span className="text-sm text-text-muted">
                    {formatDateTime(appeal.createdAt)}
                  </span>
                </div>
                <p className="font-semibold">{appeal.post.title ?? t.untitled}</p>
                <p className="text-sm">
                  {t.byCreator(appeal.creator.publicName)}{" "}
                  <Link
                    href={`/@${appeal.creator.handle}`}
                    className="font-semibold text-brand underline underline-offset-2"
                  >
                    {t.openProfile}
                  </Link>
                </p>
                <p className="text-sm">
                  <span className="font-semibold">
                    {t.removal(
                      appeal.report.resolvedBy ?? t.someone,
                      appeal.report.resolvedAt ? formatDateTime(appeal.report.resolvedAt) : "—",
                    )}
                  </span>{" "}
                  {appeal.report.resolutionNote}
                </p>
                <div className="flex flex-col gap-1">
                  <span className="text-sm font-semibold">{t.reason}</span>
                  <blockquote className="rounded-md border-l-4 border-border-strong bg-surface-muted px-3 py-2 whitespace-pre-wrap">
                    {appeal.reason}
                  </blockquote>
                </div>
                {appeal.decisionNote ? (
                  <p className="text-sm">
                    <span className="font-semibold">{t.decision}</span> {appeal.decisionNote}
                  </p>
                ) : canAct && appeal.canDecide ? (
                  <div>
                    <Button onClick={() => setDeciding(appeal)}>{t.decide}</Button>
                  </div>
                ) : canAct ? (
                  <p className="text-sm text-text-muted">{t.sameModerator}</p>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
      <DecisionDialog
        key={deciding?.id ?? "none"}
        appeal={deciding}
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
  appeal,
  onClose,
  onDone,
}: {
  appeal: AdminAppeal | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [decision, setDecision] = useState<Decision>("REVERSE");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!appeal) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/appeals/${appeal.id}/decision`, { body: { decision, note } });
      toast.show({ tone: "success", title: t.decided });
      onDone();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={appeal !== null}
      onClose={onClose}
      title={appeal ? t.decisionTitle(appeal.report.protocol) : t.decide}
      busy={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t.cancel}
          </Button>
          <Button loading={busy} disabled={note.trim().length < 3} onClick={() => void submit()}>
            {t.confirm}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error ? <Alert kind="error">{error}</Alert> : null}
        <FormField id="adm-appeal-decision" label={t.decisionLabel}>
          {(control) => (
            <Select
              {...control}
              value={decision}
              onChange={(event) => setDecision(event.target.value as Decision)}
            >
              {(["REVERSE", "UPHOLD"] as const).map((value) => (
                <option key={value} value={value}>
                  {t.decisions[value]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
        <FormField id="adm-appeal-note" label={t.note} hint={t.noteHint} required>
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
