"use client";

/**
 * Financeiro (§4.4, §10.9): divergências da conciliação e pagamentos, com reembolso
 * concedido pela administração (D52). Toda a administração consulta; só SUPER_ADMIN
 * reembolsa, resolve e roda a conferência (a API confere de qualquer jeito).
 */
import { useCallback, useState } from "react";
import {
  adminRefundInputSchema,
  formatBRL,
  type AdminPayment,
  type AdminPaymentsResponse,
  type AdminPayout,
  type PayoutStatus,
  type PaymentStatusValue,
  type ReconciliationIssue,
  type ReconciliationIssuesResponse,
} from "@pc/contracts";
import { AdminOnly } from "@/components/admin-only";
import { Button } from "@/components/ds/button";
import { Table, type Column } from "@/components/ds/data";
import { Modal } from "@/components/ds/dialog";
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
import { Checkbox, FormField, Select, Textarea } from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.admin.finance;
const paymentStatusText = MESSAGES.subscription.paymentStatus;

const PAYMENT_TONE: Record<PaymentStatusValue, BadgeTone> = {
  PENDING: "warning",
  CONFIRMED: "success",
  FAILED: "error",
  EXPIRED: "neutral",
  CANCELED: "neutral",
  REFUNDED: "info",
  CHARGED_BACK: "error",
};

const PAYMENT_STATUSES = Object.keys(PAYMENT_TONE) as PaymentStatusValue[];

export function FinanceAdmin() {
  return (
    <AdminOnly>
      <FinanceOverview />
    </AdminOnly>
  );
}

function useCanEdit(): boolean {
  const { state } = useAuth();
  return state.status === "authenticated" && state.user.role === "SUPER_ADMIN";
}

function FinanceOverview() {
  const canEdit = useCanEdit();
  return (
    <div className="flex w-full max-w-5xl flex-col gap-10">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-title-md font-bold">{t.title}</h1>
        <p className="text-text-muted">{t.lead}</p>
      </div>
      {canEdit ? null : <Alert kind="info">{t.superAdminOnly}</Alert>}
      <IssuesSection canEdit={canEdit} />
      <PayoutsSection canEdit={canEdit} />
      <PaymentsSection canEdit={canEdit} />
    </div>
  );
}

/* Nota obrigatória (reembolso e resolução) ------------------------------------------------ */

function NoteDialog({
  id,
  open,
  title,
  description,
  label,
  confirmLabel,
  destructive,
  onClose,
  onConfirm,
}: {
  /** Único na página: os dois diálogos ficam montados ao mesmo tempo. */
  id: string;
  open: boolean;
  title: string;
  description: string;
  label: string;
  confirmLabel: string;
  destructive: boolean;
  onClose: () => void;
  /** Devolve true quando deu certo (o diálogo fecha). */
  onConfirm: (note: string) => Promise<boolean>;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  function close() {
    setNote("");
    setError(undefined);
    onClose();
  }

  async function submit() {
    // Mesma regra da API (nota de 10 a 500 caracteres).
    const parsed = adminRefundInputSchema.safeParse({ note });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setBusy(true);
    try {
      if (await onConfirm(parsed.data.note)) close();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      description={description}
      closeOnBackdrop={false}
      busy={busy}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            {MESSAGES.common.cancel}
          </Button>
          <Button variant={destructive ? "danger" : "primary"} onClick={submit} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <FormField id={id} label={label} error={error} required>
        {(control) => (
          <Textarea
            {...control}
            rows={3}
            maxLength={500}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        )}
      </FormField>
    </Modal>
  );
}

/* Divergências ----------------------------------------------------------------------------- */

function IssuesSection({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const [status, setStatus] = useState<"OPEN" | "RESOLVED">("OPEN");
  const [resolving, setResolving] = useState<ReconciliationIssue | null>(null);
  const [running, setRunning] = useState(false);
  const load = useCallback(
    () => api<ReconciliationIssuesResponse>(`/admin/reconciliation?status=${status}`),
    [status],
  );
  const { data, failed, reload } = useLoader(load);

  async function runNow() {
    setRunning(true);
    try {
      const report = await api<{ checked: number; fixed: number; issues: number }>(
        "/admin/reconciliation/run",
        { method: "POST" },
      );
      toast.show({
        tone: "success",
        title: t.issues.ran(report.checked, report.fixed, report.issues),
      });
      reload();
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setRunning(false);
    }
  }

  async function resolve(note: string): Promise<boolean> {
    if (!resolving) return false;
    try {
      await api(`/admin/reconciliation/${resolving.id}/resolve`, { body: { note } });
      toast.show({ tone: "success", title: t.issues.resolved });
      reload();
      return true;
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
      return false;
    }
  }

  return (
    <section className="flex flex-col gap-4" aria-labelledby="finance-issues">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex max-w-2xl flex-col gap-1">
          <h2 id="finance-issues" className="font-display text-title-sm font-bold">
            {t.issues.title}
          </h2>
          <p className="text-sm text-text-muted">{t.issues.lead}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <FormField id="issues-status" label={t.issues.filter}>
            {(control) => (
              <Select
                {...control}
                value={status}
                onChange={(event) => setStatus(event.target.value as "OPEN" | "RESOLVED")}
              >
                <option value="OPEN">{t.issues.status.OPEN}</option>
                <option value="RESOLVED">{t.issues.status.RESOLVED}</option>
              </Select>
            )}
          </FormField>
          {canEdit ? (
            <Button variant="secondary" loading={running} onClick={runNow}>
              {t.issues.run}
            </Button>
          ) : null}
        </div>
      </div>
      {failed && !data ? (
        <ErrorState
          title={t.issues.loadError}
          action={
            <Button variant="secondary" onClick={reload}>
              {MESSAGES.common.retry}
            </Button>
          }
        />
      ) : !data ? (
        <LoadingRegion>
          <Skeleton className="h-24 w-full rounded-lg" />
        </LoadingRegion>
      ) : data.issues.length === 0 ? (
        <EmptyState title={t.issues.empty} headingLevel={3} />
      ) : (
        <ul className="flex flex-col gap-3">
          {data.issues.map((issue) => (
            <li key={issue.id}>
              <Card padding="md" className="flex flex-col gap-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="font-semibold">{t.issues.kind[issue.kind]}</h3>
                  <span className="text-sm text-text-muted">
                    {t.issues.found(formatDateTime(issue.createdAt))}
                  </span>
                </div>
                <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
                  {issue.paymentId ? (
                    <>
                      <dt className="text-text-muted">{t.issues.paymentLabel}</dt>
                      <dd className="font-mono break-all">{issue.paymentId}</dd>
                    </>
                  ) : null}
                  {issue.providerChargeId ? (
                    <>
                      <dt className="text-text-muted">{t.issues.chargeLabel}</dt>
                      <dd className="font-mono break-all">{issue.providerChargeId}</dd>
                    </>
                  ) : null}
                  {Object.entries(issue.details).map(([key, value]) => (
                    <DetailRow key={key} name={key} value={value} />
                  ))}
                </dl>
                {issue.status === "RESOLVED" ? (
                  <p className="text-sm text-text-muted">
                    {t.issues.resolvedBy(
                      issue.resolvedBy ?? "—",
                      issue.resolvedAt ? formatDateTime(issue.resolvedAt) : "—",
                    )}
                    {issue.resolutionNote ? `: ${issue.resolutionNote}` : null}
                  </p>
                ) : canEdit ? (
                  <div>
                    <Button variant="secondary" size="sm" onClick={() => setResolving(issue)}>
                      {t.issues.resolve}
                    </Button>
                  </div>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
      <NoteDialog
        id="finance-resolve-note"
        open={resolving !== null}
        title={t.issues.resolveTitle}
        description={t.issues.resolveBody}
        label={t.issues.note}
        confirmLabel={t.issues.resolveConfirm}
        destructive={false}
        onClose={() => setResolving(null)}
        onConfirm={resolve}
      />
    </section>
  );
}

/** Detalhe técnico da divergência: valores em centavos aparecem em reais. */
function DetailRow({ name, value }: { name: string; value: string | number | boolean | null }) {
  const shown =
    typeof value === "number" && name.endsWith("Cents") ? formatBRL(value) : String(value ?? "—");
  return (
    <>
      <dt className="text-text-muted">{t.issues.detailLabels[name] ?? name}</dt>
      <dd className="break-all">{shown}</dd>
    </>
  );
}

/* Pagamentos ------------------------------------------------------------------------------- */

function PaymentsSection({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const [status, setStatus] = useState<PaymentStatusValue | "">("");
  const [onlySurplus, setOnlySurplus] = useState(false);
  const [extra, setExtra] = useState<{
    payments: AdminPayment[];
    nextCursor: string | null;
  } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refunding, setRefunding] = useState<AdminPayment | null>(null);
  const [changed, setChanged] = useState<Record<string, AdminPayment>>({});

  const query = useCallback(
    (cursor?: string) => {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (onlySurplus) params.set("surplus", "true");
      if (cursor) params.set("cursor", cursor);
      const qs = params.toString();
      return api<AdminPaymentsResponse>(`/admin/payments${qs ? `?${qs}` : ""}`);
    },
    [status, onlySurplus],
  );
  const load = useCallback(() => {
    setExtra(null);
    return query();
  }, [query]);
  const { data, failed, reload } = useLoader(load);

  const rows = [...(data?.payments ?? []), ...(extra?.payments ?? [])].map(
    (row) => changed[row.id] ?? row,
  );
  const nextCursor = extra ? extra.nextCursor : (data?.nextCursor ?? null);

  async function loadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const page = await query(nextCursor);
      setExtra((prev) => ({
        payments: [...(prev?.payments ?? []), ...page.payments],
        nextCursor: page.nextCursor,
      }));
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setLoadingMore(false);
    }
  }

  async function refund(note: string): Promise<boolean> {
    if (!refunding) return false;
    try {
      const next = await api<AdminPayment>(`/admin/payments/${refunding.id}/refund`, {
        body: { note },
      });
      setChanged((prev) => ({ ...prev, [next.id]: next }));
      const outcome = next.refund?.status;
      toast.show(
        outcome === "SUCCEEDED"
          ? { tone: "success", title: t.payments.refunded }
          : outcome === "FAILED"
            ? { tone: "error", title: t.payments.refundFailed }
            : { tone: "info", title: t.payments.refundPending },
      );
      return true;
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
      return false;
    }
  }

  const columns: readonly Column<AdminPayment>[] = [
    { key: "date", header: t.payments.colDate, cell: (row) => formatDateTime(row.createdAt) },
    {
      key: "payer",
      header: t.payments.colPayer,
      cell: (row) => (
        <span className="flex flex-col">
          <span>{row.payer.displayName}</span>
          <span className="text-sm break-all text-text-muted">{row.payer.email}</span>
        </span>
      ),
    },
    {
      key: "creator",
      header: t.payments.colCreator,
      hideOnMobile: true,
      cell: (row) => `@${row.creator.handle}`,
    },
    {
      key: "amount",
      header: t.payments.colAmount,
      align: "end",
      cell: (row) => (
        <span className="tabular-nums">
          {formatBRL(row.amountCents)}
          <span className="block text-sm text-text-muted">
            {MESSAGES.checkout.methods[row.method]}
          </span>
        </span>
      ),
    },
    {
      key: "status",
      header: t.payments.colStatus,
      cell: (row) => (
        <span className="flex flex-wrap gap-1">
          <Badge tone={PAYMENT_TONE[row.status]}>{paymentStatusText[row.status]}</Badge>
          {row.surplus ? <Badge tone="warning">{t.payments.surplus}</Badge> : null}
          {row.lateConfirmation ? <Badge tone="warning">{t.payments.late}</Badge> : null}
          {row.refund ? (
            <Badge tone={row.refund.status === "FAILED" ? "error" : "info"}>
              {t.payments.refundStatus[row.refund.status]}
            </Badge>
          ) : null}
          {row.isTest ? <Badge tone="neutral">{t.payments.test}</Badge> : null}
        </span>
      ),
    },
    {
      key: "actions",
      header: t.payments.colActions,
      cell: (row) =>
        canEdit && row.canRefund ? (
          <Button variant="ghost" size="sm" onClick={() => setRefunding(row)}>
            {t.payments.refund}
          </Button>
        ) : null,
    },
  ];

  return (
    <section className="flex flex-col gap-4" aria-labelledby="finance-payments">
      <h2 id="finance-payments" className="font-display text-title-sm font-bold">
        {t.payments.title}
      </h2>
      <div className="flex flex-wrap items-end gap-4">
        <FormField id="payments-status" label={t.payments.filter}>
          {(control) => (
            <Select
              {...control}
              value={status}
              onChange={(event) => setStatus(event.target.value as PaymentStatusValue | "")}
            >
              <option value="">{t.payments.all}</option>
              {PAYMENT_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {paymentStatusText[value]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
        <Checkbox
          id="payments-surplus"
          label={t.payments.onlySurplus}
          checked={onlySurplus}
          onChange={(event) => setOnlySurplus(event.target.checked)}
        />
      </div>
      {failed && !data ? (
        <ErrorState
          title={t.payments.loadError}
          action={
            <Button variant="secondary" onClick={reload}>
              {MESSAGES.common.retry}
            </Button>
          }
        />
      ) : !data ? (
        <LoadingRegion>
          <Skeleton className="h-64 w-full rounded-lg" />
        </LoadingRegion>
      ) : (
        <>
          <Table
            caption={{ text: t.payments.title }}
            rowKey={(row) => row.id}
            rows={rows}
            columns={columns}
            empty={<EmptyState title={t.payments.empty} headingLevel={3} />}
          />
          {nextCursor ? (
            <div>
              <Button variant="secondary" loading={loadingMore} onClick={loadMore}>
                {t.payments.more}
              </Button>
            </div>
          ) : null}
        </>
      )}
      <NoteDialog
        id="finance-refund-note"
        open={refunding !== null}
        title={t.payments.refundTitle}
        description={
          refunding
            ? t.payments.refundBody(formatBRL(refunding.amountCents), refunding.payer.displayName)
            : ""
        }
        label={t.payments.reason}
        confirmLabel={t.payments.refundConfirm}
        destructive
        onClose={() => setRefunding(null)}
        onConfirm={refund}
      />
    </section>
  );
}

/* Repasses -------------------------------------------------------------------------------- */

const tp = t.payouts;
const payoutStatusText = MESSAGES.payouts.status;
const PAYOUT_TONE: Record<PayoutStatus, BadgeTone> = {
  REQUESTED: "warning",
  APPROVED: "info",
  PROCESSING: "info",
  PAID: "success",
  FAILED: "error",
  REJECTED: "neutral",
};
const PAYOUT_STATUSES = Object.keys(PAYOUT_TONE) as PayoutStatus[];

function PayoutsSection({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const [status, setStatus] = useState<PayoutStatus | "">("REQUESTED");
  const [rejecting, setRejecting] = useState<AdminPayout | null>(null);
  const [approving, setApproving] = useState<string | null>(null);
  const [changed, setChanged] = useState<Record<string, AdminPayout>>({});
  const load = useCallback(
    () => api<{ items: AdminPayout[] }>(`/admin/payouts${status ? `?status=${status}` : ""}`),
    [status],
  );
  const { data, failed, reload } = useLoader(load);
  const rows = (data?.items ?? []).map((row) => changed[row.id] ?? row);

  async function approve(row: AdminPayout) {
    setApproving(row.id);
    try {
      const next = await api<AdminPayout>(`/admin/payouts/${row.id}/approve`, { body: {} });
      setChanged((prev) => ({ ...prev, [next.id]: next }));
      toast.show(
        next.status === "PAID"
          ? { tone: "success", title: tp.paid }
          : next.status === "FAILED"
            ? { tone: "error", title: tp.failed }
            : { tone: "info", title: tp.processing },
      );
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setApproving(null);
    }
  }

  async function reject(reason: string): Promise<boolean> {
    if (!rejecting) return false;
    try {
      const next = await api<AdminPayout>(`/admin/payouts/${rejecting.id}/reject`, {
        body: { reason },
      });
      setChanged((prev) => ({ ...prev, [next.id]: next }));
      toast.show({ tone: "success", title: tp.rejected });
      return true;
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
      return false;
    }
  }

  const columns: readonly Column<AdminPayout>[] = [
    { key: "date", header: tp.colDate, cell: (row) => formatDateTime(row.createdAt) },
    {
      key: "creator",
      header: tp.colCreator,
      cell: (row) => (
        <span className="flex flex-col">
          <span>{row.creator.publicName}</span>
          <span className="text-sm text-text-muted">@{row.creator.handle}</span>
        </span>
      ),
    },
    {
      key: "account",
      header: tp.colAccount,
      hideOnMobile: true,
      cell: (row) => (
        <span className="flex flex-col text-sm">
          <span>
            {row.holderName} · {row.documentMasked}
          </span>
          <span className="text-text-muted">{row.pixKeyMasked}</span>
        </span>
      ),
    },
    {
      key: "amount",
      header: tp.colAmount,
      align: "end",
      cell: (row) => <span className="tabular-nums">{formatBRL(row.amountCents)}</span>,
    },
    {
      key: "status",
      header: tp.colStatus,
      cell: (row) => (
        <span className="flex flex-wrap gap-1">
          <Badge tone={PAYOUT_TONE[row.status]}>{payoutStatusText[row.status]}</Badge>
          {row.isTest ? <Badge tone="neutral">{t.payments.test}</Badge> : null}
        </span>
      ),
    },
    {
      key: "actions",
      header: tp.colActions,
      cell: (row) =>
        canEdit && row.status === "REQUESTED" ? (
          <span className="flex flex-wrap gap-2">
            <Button size="sm" loading={approving === row.id} onClick={() => void approve(row)}>
              {tp.approve}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setRejecting(row)}>
              {tp.reject}
            </Button>
          </span>
        ) : null,
    },
  ];

  return (
    <section className="flex flex-col gap-4" aria-labelledby="finance-payouts">
      <h2 id="finance-payouts" className="font-display text-title-sm font-bold">
        {tp.title}
      </h2>
      <p className="text-sm text-text-muted">{tp.lead}</p>
      <div className="flex flex-wrap items-end gap-4">
        <FormField id="payouts-status" label={tp.filter}>
          {(control) => (
            <Select
              {...control}
              value={status}
              onChange={(event) => setStatus(event.target.value as PayoutStatus | "")}
            >
              <option value="">{t.payments.all}</option>
              {PAYOUT_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {payoutStatusText[value]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
      </div>
      {failed && !data ? (
        <ErrorState
          title={tp.loadError}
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
          caption={{ text: tp.title }}
          rowKey={(row) => row.id}
          rows={rows}
          columns={columns}
          empty={<EmptyState title={tp.empty} headingLevel={3} />}
        />
      )}
      <NoteDialog
        id="finance-payout-reject-note"
        open={rejecting !== null}
        title={tp.rejectTitle}
        description={
          rejecting
            ? tp.rejectBody(formatBRL(rejecting.amountCents), rejecting.creator.publicName)
            : ""
        }
        label={t.payments.reason}
        confirmLabel={tp.rejectConfirm}
        destructive
        onClose={() => setRejecting(null)}
        onConfirm={reject}
      />
    </section>
  );
}
