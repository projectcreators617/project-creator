"use client";

import { useCallback, useState, type FormEvent } from "react";
import {
  formatBRL,
  parseBRLInput,
  payoutAccountInputSchema,
  PIX_KEY_TYPE_LABELS,
  PIX_KEY_TYPES,
  type CreatorFinance,
  type Payout,
  type PersonType,
  type PixKeyType,
  type StatementEntry,
  type StatementResponse,
} from "@pc/contracts";
import { Button } from "@/components/ds/button";
import { Table, type Column } from "@/components/ds/data";
import {
  Alert,
  Badge,
  Card,
  ErrorState,
  LoadingRegion,
  Skeleton,
  StatCard,
} from "@/components/ds/display";
import { Modal } from "@/components/ds/dialog";
import { FormField, Input, Select } from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { CreatorOnly } from "@/components/creator-only";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.payouts;

export function FinanceView() {
  return (
    <CreatorOnly>
      {() => (
        <div className="flex w-full max-w-4xl flex-col gap-6">
          <h1 className="font-display text-title-md font-bold">{t.title}</h1>
          <FinanceLoader />
        </div>
      )}
    </CreatorOnly>
  );
}

function FinanceLoader() {
  const fetcher = useCallback(() => api<CreatorFinance>("/me/creator/finance"), []);
  const { data, failed, reload } = useLoader(fetcher);
  const [fresh, setFresh] = useState<CreatorFinance | null>(null);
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
  const finance = fresh ?? data;
  if (!finance) {
    return (
      <LoadingRegion>
        <Skeleton className="h-80 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  return <Finance finance={finance} onChange={setFresh} />;
}

function Finance({
  finance,
  onChange,
}: {
  finance: CreatorFinance;
  onChange: (next: CreatorFinance) => void;
}) {
  const test = finance.payouts.some((payout) => payout.isTest) || finance.account?.simulatedCheck;
  return (
    <>
      <p className="text-text-muted">{t.lead(finance.balanceReleaseDays)}</p>
      {test ? <Alert kind="info">{t.simulated}</Alert> : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label={t.balances.pending} value={formatBRL(finance.pendingCents)} />
        <StatCard label={t.balances.available} value={formatBRL(finance.availableCents)} />
        <StatCard label={t.balances.inPayout} value={formatBRL(finance.inPayoutCents)} />
        <StatCard label={t.balances.paidOut} value={formatBRL(finance.paidOutCents)} />
      </div>
      {finance.availableCents < 0 ? <Alert kind="warning">{t.negative}</Alert> : null}
      <AccountSection finance={finance} onChange={onChange} />
      <RequestSection finance={finance} onChange={onChange} />
      <HistorySection payouts={finance.payouts} />
      <StatementSection />
    </>
  );
}

/* Chave Pix ------------------------------------------------------------------------------- */

interface AccountForm {
  personType: PersonType;
  holderName: string;
  document: string;
  pixKeyType: PixKeyType;
  pixKey: string;
  code: string;
}

const EMPTY_FORM: AccountForm = {
  personType: "INDIVIDUAL",
  holderName: "",
  document: "",
  pixKeyType: "CPF",
  pixKey: "",
  code: "",
};

function AccountSection({
  finance,
  onChange,
}: {
  finance: CreatorFinance;
  onChange: (next: CreatorFinance) => void;
}) {
  const [open, setOpen] = useState(false);
  const account = finance.account;
  return (
    <Card padding="lg" className="flex flex-col gap-3">
      <h2 className="font-display text-title-sm font-bold">{t.account.title}</h2>
      <p className="text-sm text-text-muted">{t.account.lead}</p>
      {account ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-text-muted">{t.account.holder}</dt>
          <dd>
            {account.holderName} · {account.documentMasked}
          </dd>
          <dt className="text-text-muted">{t.account.key}</dt>
          <dd>
            {PIX_KEY_TYPE_LABELS[account.pixKeyType]} · {account.pixKeyMasked}
          </dd>
        </dl>
      ) : (
        <p className="text-sm">{t.account.empty}</p>
      )}
      {account?.simulatedCheck ? (
        <p className="text-caption text-text-muted">{t.account.simulatedCheck}</p>
      ) : null}
      {finance.accountLockedUntil ? (
        <Alert kind="warning">
          {t.account.lockedUntil(formatDateTime(finance.accountLockedUntil))}
        </Alert>
      ) : null}
      <div>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          {account ? t.account.change : t.account.add}
        </Button>
      </div>
      <AccountDialog
        open={open}
        onClose={() => setOpen(false)}
        onSaved={(next) => {
          setOpen(false);
          onChange(next);
        }}
      />
    </Card>
  );
}

function AccountDialog({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (next: CreatorFinance) => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState<AccountForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<Partial<Record<keyof AccountForm, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (field: keyof AccountForm, value: string) =>
    setForm((current) => ({ ...current, [field]: value }));

  const close = () => {
    setForm(EMPTY_FORM);
    setErrors({});
    setFormError(null);
    onClose();
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    setFormError(null);
    const parsed = payoutAccountInputSchema.safeParse(form);
    if (!parsed.success) {
      const next: Partial<Record<keyof AccountForm, string>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as keyof AccountForm;
        next[field] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const next = await api<CreatorFinance>("/me/creator/payout-account", {
        method: "PUT",
        body: parsed.data,
      });
      toast.show({ tone: "success", title: t.account.saved });
      setForm(EMPTY_FORM);
      onSaved(next);
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fieldErrors).length > 0) {
        setErrors(error.fieldErrors as Partial<Record<keyof AccountForm, string>>);
      } else {
        setFormError(errorMessage(error));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={t.account.title}
      description={t.account.lead}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            {t.account.cancel}
          </Button>
          <Button onClick={() => void submit()} loading={busy}>
            {t.account.save}
          </Button>
        </>
      }
    >
      <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
        {formError ? <Alert kind="error">{formError}</Alert> : null}
        <FormField id="payout-person" label={t.account.personType} required>
          {(control) => (
            <Select
              {...control}
              value={form.personType}
              onChange={(event) => set("personType", event.target.value)}
            >
              {(["INDIVIDUAL", "COMPANY"] as const).map((person) => (
                <option key={person} value={person}>
                  {t.account.person[person]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
        <FormField
          id="payout-holder"
          label={t.account.holderName}
          error={errors.holderName}
          required
        >
          {(control) => (
            <Input
              {...control}
              autoComplete="name"
              value={form.holderName}
              onChange={(event) => set("holderName", event.target.value)}
            />
          )}
        </FormField>
        <FormField
          id="payout-document"
          label={t.account.document(form.personType)}
          error={errors.document}
          required
        >
          {(control) => (
            <Input
              {...control}
              inputMode="numeric"
              autoComplete="off"
              value={form.document}
              onChange={(event) => set("document", event.target.value)}
            />
          )}
        </FormField>
        <FormField
          id="payout-key-type"
          label={t.account.keyType}
          error={errors.pixKeyType}
          required
        >
          {(control) => (
            <Select
              {...control}
              value={form.pixKeyType}
              onChange={(event) => set("pixKeyType", event.target.value)}
            >
              {PIX_KEY_TYPES.map((type) => (
                <option key={type} value={type}>
                  {PIX_KEY_TYPE_LABELS[type]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
        <FormField id="payout-key" label={t.account.key} error={errors.pixKey} required>
          {(control) => (
            <Input
              {...control}
              autoComplete="off"
              value={form.pixKey}
              onChange={(event) => set("pixKey", event.target.value)}
            />
          )}
        </FormField>
        <FormField
          id="payout-account-code"
          label={t.account.code}
          hint={t.account.codeHint}
          error={errors.code}
          required
        >
          {(control) => (
            <Input
              {...control}
              autoComplete="one-time-code"
              value={form.code}
              onChange={(event) => set("code", event.target.value)}
            />
          )}
        </FormField>
      </form>
    </Modal>
  );
}

/* Pedido de repasse ----------------------------------------------------------------------- */

function RequestSection({
  finance,
  onChange,
}: {
  finance: CreatorFinance;
  onChange: (next: CreatorFinance) => void;
}) {
  const toast = useToast();
  const [amount, setAmount] = useState("");
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<{ amount?: string; code?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Uma chave por pedido: reenviar (duplo clique, rede lenta) não pede duas vezes.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const cents = parseBRLInput(amount);
    const next: { amount?: string; code?: string } = {};
    if (cents === null || cents <= 0)
      next.amount = MESSAGES.payouts.request.amountHint(
        formatBRL(finance.payoutMinCents),
        formatBRL(finance.availableCents),
      );
    if (code.trim().length < 6) next.code = t.account.codeHint;
    setErrors(next);
    if (cents === null || Object.keys(next).length > 0) return;
    setBusy(true);
    try {
      const result = await api<CreatorFinance>("/me/creator/payouts", {
        body: { amountCents: cents, code: code.trim() },
        idempotencyKey,
      });
      toast.show({ tone: "success", title: t.request.done });
      setAmount("");
      setCode("");
      setIdempotencyKey(crypto.randomUUID());
      onChange(result);
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors["code"]) {
        setErrors({ code: error.fieldErrors["code"] });
      } else {
        setFormError(errorMessage(error));
      }
      setIdempotencyKey(crypto.randomUUID());
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card padding="lg" className="flex flex-col gap-3">
      <h2 className="font-display text-title-sm font-bold">{t.request.title}</h2>
      {finance.blockers.length > 0 ? (
        <Alert kind="info" title={t.request.blockedTitle}>
          <ul className="list-disc pl-5">
            {finance.blockers.map((blocker) => (
              <li key={blocker}>{t.request.blockers[blocker]}</li>
            ))}
          </ul>
        </Alert>
      ) : (
        <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
          {formError ? <Alert kind="error">{formError}</Alert> : null}
          <FormField
            id="payout-amount"
            label={t.request.amount}
            hint={t.request.amountHint(
              formatBRL(finance.payoutMinCents),
              formatBRL(finance.availableCents),
            )}
            error={errors.amount}
            required
          >
            {(control) => (
              <Input
                {...control}
                inputMode="decimal"
                autoComplete="off"
                placeholder="50,00"
                className="max-w-48"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            )}
          </FormField>
          <FormField
            id="payout-request-code"
            label={t.account.code}
            hint={t.account.codeHint}
            error={errors.code}
            required
          >
            {(control) => (
              <Input
                {...control}
                autoComplete="one-time-code"
                className="max-w-48"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            )}
          </FormField>
          <div>
            <Button type="submit" loading={busy}>
              {t.request.submit}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

/* Histórico ------------------------------------------------------------------------------- */

const STATUS_TONE: Record<Payout["status"], "neutral" | "info" | "success" | "warning" | "error"> =
  {
    REQUESTED: "info",
    APPROVED: "info",
    PROCESSING: "info",
    PAID: "success",
    FAILED: "error",
    REJECTED: "warning",
  };

function HistorySection({ payouts }: { payouts: Payout[] }) {
  const columns: Column<Payout>[] = [
    { key: "date", header: t.history.date, cell: (row) => formatDate(row.createdAt) },
    {
      key: "amount",
      header: t.history.amount,
      align: "end",
      cell: (row) => <span className="tabular">{formatBRL(row.amountCents)}</span>,
    },
    { key: "key", header: t.history.key, hideOnMobile: true, cell: (row) => row.pixKeyMasked },
    {
      key: "status",
      header: t.history.status,
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <Badge tone={STATUS_TONE[row.status]}>{t.status[row.status]}</Badge>
          {row.isTest ? <Badge tone="neutral">{t.history.test}</Badge> : null}
          {row.rejectionReason ? (
            <span className="text-caption text-text-muted">{row.rejectionReason}</span>
          ) : null}
        </span>
      ),
    },
  ];
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-title-sm font-bold">{t.history.title}</h2>
      <Table
        caption={{ text: t.history.title }}
        columns={columns}
        rows={payouts}
        rowKey={(row) => row.id}
        empty={t.history.empty}
      />
    </section>
  );
}

/* Extrato --------------------------------------------------------------------------------- */

const ts = MESSAGES.payouts.statement;

function StatementSituation({ entry }: { entry: StatementEntry }) {
  return (
    <span className="flex flex-wrap gap-1">
      {entry.status === "REFUNDED" ? (
        <Badge tone="info">{ts.refunded}</Badge>
      ) : entry.status === "CHARGED_BACK" ? (
        <Badge tone="error">{ts.chargedBack}</Badge>
      ) : entry.released ? (
        <Badge tone="success">{ts.released}</Badge>
      ) : (
        <Badge tone="warning">{ts.pending}</Badge>
      )}
      {entry.isTest ? <Badge tone="neutral">{ts.test}</Badge> : null}
    </span>
  );
}

function StatementSection() {
  const toast = useToast();
  const fetcher = useCallback(() => api<StatementResponse>("/me/creator/statement"), []);
  const { data, failed, reload } = useLoader(fetcher);
  const [extra, setExtra] = useState<StatementResponse | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const entries = [...(data?.entries ?? []), ...(extra?.entries ?? [])];
  const nextCursor = extra ? extra.nextCursor : (data?.nextCursor ?? null);

  async function loadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const page = await api<StatementResponse>(`/me/creator/statement?cursor=${nextCursor}`);
      setExtra((prev) => ({
        entries: [...(prev?.entries ?? []), ...page.entries],
        nextCursor: page.nextCursor,
      }));
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setLoadingMore(false);
    }
  }

  const money = (cents: number) => <span className="tabular">{formatBRL(cents)}</span>;
  const columns: Column<StatementEntry>[] = [
    { key: "date", header: ts.date, cell: (row) => formatDate(row.confirmedAt) },
    { key: "plan", header: ts.plan, hideOnMobile: true, cell: (row) => row.planName ?? "—" },
    { key: "gross", header: ts.gross, align: "end", cell: (row) => money(row.grossCents) },
    {
      key: "fee",
      header: ts.fee,
      align: "end",
      hideOnMobile: true,
      cell: (row) => money(row.feeCents),
    },
    {
      key: "commission",
      header: ts.commission,
      align: "end",
      hideOnMobile: true,
      cell: (row) => (
        <span className="tabular">
          {formatBRL(row.commissionCents)}
          <span className="block text-caption text-text-muted">
            {(row.commissionBasisPoints / 100).toLocaleString("pt-BR")}%
          </span>
        </span>
      ),
    },
    { key: "net", header: ts.net, align: "end", cell: (row) => money(row.netCents) },
    { key: "situation", header: ts.situation, cell: (row) => <StatementSituation entry={row} /> },
  ];

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-title-sm font-bold">{ts.title}</h2>
      <p className="text-sm text-text-muted">{ts.lead}</p>
      {failed && !data ? (
        <ErrorState
          title={ts.loadError}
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
        <>
          <Table
            caption={{ text: ts.title }}
            columns={columns}
            rows={entries}
            rowKey={(row) => row.paymentId}
            empty={ts.empty}
          />
          {nextCursor ? (
            <div>
              <Button variant="secondary" loading={loadingMore} onClick={() => void loadMore()}>
                {ts.more}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
