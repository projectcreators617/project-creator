"use client";

/**
 * Comissão da plataforma (D30): global e por criador, com histórico. Todos da administração
 * consultam; só SUPER_ADMIN altera (a API confere de qualquer jeito).
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useCallback, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  COMMISSION_MESSAGES,
  formatBasisPoints,
  handleSchema,
  parseBasisPointsInput,
  type AdminCommissionResponse,
  type AdminCreatorCommissionResponse,
  type CommissionRuleView,
} from "@pc/contracts";
import { AdminOnly } from "@/components/admin-only";
import { Button } from "@/components/ds/button";
import { Table, type Column } from "@/components/ds/data";
import { ConfirmDialog } from "@/components/ds/dialog";
import {
  Alert,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  Skeleton,
} from "@/components/ds/display";
import { FormField, Input, Textarea } from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { api, ApiError, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.admin.commission;

const loadOverview = () => api<AdminCommissionResponse>("/admin/commission");

export function CommissionAdmin() {
  return (
    <AdminOnly>
      <Overview />
    </AdminOnly>
  );
}

function useCanEdit(): boolean {
  const { state } = useAuth();
  return state.status === "authenticated" && state.user.role === "SUPER_ADMIN";
}

function Overview() {
  const canEdit = useCanEdit();
  const { data, failed, reload } = useLoader(loadOverview);

  return (
    <div className="flex w-full max-w-4xl flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-title-md font-bold">{t.title}</h1>
        <p className="text-text-muted">{t.lead}</p>
      </div>
      {canEdit ? null : <Alert kind="info">{t.superAdminOnly}</Alert>}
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
          <Skeleton className="h-48 w-full rounded-lg" />
        </LoadingRegion>
      ) : (
        <>
          <Card padding="lg" className="flex flex-col gap-5">
            <div className="flex flex-col gap-1">
              <h2 className="font-display text-title-sm font-bold">{t.globalTitle}</h2>
              <p className="font-display text-title-lg font-bold">
                {formatBasisPoints(data.global.basisPoints)}
              </p>
              <p className="text-sm text-text-muted">
                {t.since(formatDateTime(data.global.effectiveFrom))}
              </p>
            </div>
            {canEdit ? (
              <CommissionForm
                idPrefix="global"
                submitLabel={t.saveGlobal}
                confirmTitle={t.confirmGlobalTitle}
                consequence={(basisPoints) =>
                  t.confirmGlobal(
                    formatBasisPoints(data.global.basisPoints),
                    formatBasisPoints(basisPoints),
                  )
                }
                successMessage={t.savedGlobal}
                send={(basisPoints, reason) =>
                  api("/admin/commission/global", {
                    method: "PUT",
                    body: { basisPoints, reason },
                  })
                }
                onSaved={reload}
              />
            ) : null}
          </Card>
          <RuleHistory caption={t.historyTitle} rules={data.globalHistory} empty={null} />
          <section className="flex flex-col gap-3" aria-labelledby="commission-overrides">
            <h2 id="commission-overrides" className="font-display text-title-sm font-bold">
              {t.overridesTitle}
            </h2>
            <Table
              caption={{ text: t.overridesTitle }}
              rowKey={(row) => row.creator.id}
              rows={data.overrides}
              columns={overrideColumns}
              empty={<EmptyState title={t.overridesEmpty} />}
            />
          </section>
          <CreatorLookup
            canEdit={canEdit}
            globalBasisPoints={data.global.basisPoints}
            onChanged={reload}
          />
        </>
      )}
    </div>
  );
}

const overrideColumns: readonly Column<AdminCommissionResponse["overrides"][number]>[] = [
  {
    key: "creator",
    header: t.colCreator,
    cell: (row) => (
      <span>
        {row.creator.publicName} <span className="text-text-muted">@{row.creator.handle}</span>
      </span>
    ),
  },
  {
    key: "percent",
    header: t.colPercent,
    align: "end",
    cell: (row) => formatBasisPoints(row.basisPoints),
  },
  {
    key: "since",
    header: t.colDate,
    hideOnMobile: true,
    cell: (row) => formatDateTime(row.effectiveFrom),
  },
];

const ruleColumns: readonly Column<CommissionRuleView>[] = [
  { key: "date", header: t.colDate, cell: (rule) => formatDateTime(rule.effectiveFrom) },
  {
    key: "percent",
    header: t.colPercent,
    align: "end",
    cell: (rule) =>
      rule.basisPoints === null ? t.backToGlobal : formatBasisPoints(rule.basisPoints),
  },
  { key: "reason", header: t.colReason, cell: (rule) => rule.reason },
  {
    key: "by",
    header: t.colBy,
    hideOnMobile: true,
    cell: (rule) => rule.createdBy ?? t.system,
  },
];

function RuleHistory({
  caption,
  rules,
  empty,
}: {
  caption: string;
  rules: readonly CommissionRuleView[];
  empty: ReactNode;
}) {
  return (
    <Table
      caption={{ text: caption, visible: true }}
      rowKey={(rule) => rule.id}
      rows={rules}
      columns={ruleColumns}
      empty={empty}
    />
  );
}

/** Percentual digitado ("12,5") e motivo; vira pontos-base só ao enviar. */
const commissionFormSchema = z.object({
  percent: z.string().refine((value) => parseBasisPointsInput(value) !== null, t.percentInvalid),
  reason: z
    .string()
    .trim()
    .min(3, COMMISSION_MESSAGES.reasonRequired)
    .max(500, COMMISSION_MESSAGES.reasonTooLong),
});
type CommissionFormValues = z.infer<typeof commissionFormSchema>;

function CommissionForm({
  idPrefix,
  submitLabel,
  confirmTitle,
  consequence,
  successMessage,
  send,
  onSaved,
}: {
  idPrefix: string;
  submitLabel: string;
  confirmTitle: string;
  consequence: (basisPoints: number) => string;
  successMessage: string;
  send: (basisPoints: number, reason: string) => Promise<unknown>;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [pending, setPending] = useState<{ basisPoints: number; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CommissionFormValues>({
    resolver: zodResolver(commissionFormSchema),
    defaultValues: { percent: "", reason: "" },
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    const basisPoints = parseBasisPointsInput(values.percent);
    if (basisPoints === null) return;
    setPending({ basisPoints, reason: values.reason.trim() });
  });

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    try {
      await send(pending.basisPoints, pending.reason);
      toast.show({ tone: "success", title: successMessage });
      setPending(null);
      reset();
      onSaved();
    } catch (error) {
      setPending(null);
      setFormError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? <Alert kind="error">{formError}</Alert> : null}
      <FormField
        id={`${idPrefix}-percent`}
        label={t.percent}
        hint={t.percentHint}
        error={errors.percent?.message}
        required
      >
        {(control) => (
          <Input
            {...control}
            inputMode="decimal"
            autoComplete="off"
            className="max-w-32"
            {...register("percent")}
          />
        )}
      </FormField>
      <FormField
        id={`${idPrefix}-reason`}
        label={t.reason}
        hint={t.reasonHint}
        error={errors.reason?.message}
        required
      >
        {(control) => <Textarea {...control} rows={2} {...register("reason")} />}
      </FormField>
      <div>
        <Button type="submit">{submitLabel}</Button>
      </div>
      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={confirm}
        title={confirmTitle}
        consequence={pending ? consequence(pending.basisPoints) : ""}
        confirmLabel={t.confirm}
        destructive={false}
        busy={busy}
      />
    </form>
  );
}

const lookupSchema = z.object({ handle: handleSchema });

function CreatorLookup({
  canEdit,
  globalBasisPoints,
  onChanged,
}: {
  canEdit: boolean;
  globalBasisPoints: number;
  onChanged: () => void;
}) {
  const [handle, setHandle] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<{ handle: string }>({
    resolver: zodResolver(lookupSchema),
    defaultValues: { handle: "" },
  });
  const onSubmit = handleSubmit((values) => setHandle(values.handle));

  return (
    <section className="flex flex-col gap-4" aria-labelledby="commission-creator">
      <h2 id="commission-creator" className="font-display text-title-sm font-bold">
        {t.findTitle}
      </h2>
      <form onSubmit={onSubmit} noValidate className="flex flex-wrap items-end gap-3">
        <FormField
          id="commission-handle"
          label={t.findLabel}
          error={errors.handle?.message}
          className="w-64"
        >
          {(control) => (
            <Input
              {...control}
              autoComplete="off"
              autoCapitalize="none"
              {...register("handle", {
                setValueAs: (value: string) => value.trim().replace(/^@/, "").toLowerCase(),
              })}
            />
          )}
        </FormField>
        <Button type="submit" variant="secondary">
          {t.find}
        </Button>
      </form>
      {handle ? (
        <CreatorCommission
          key={handle}
          handle={handle}
          canEdit={canEdit}
          globalBasisPoints={globalBasisPoints}
          onChanged={onChanged}
        />
      ) : null}
    </section>
  );
}

function CreatorCommission({
  handle,
  canEdit,
  globalBasisPoints,
  onChanged,
}: {
  handle: string;
  canEdit: boolean;
  globalBasisPoints: number;
  onChanged: () => void;
}) {
  const toast = useToast();
  const load = useCallback(
    () =>
      api<AdminCreatorCommissionResponse>(`/admin/commission/creators/${handle}`).catch(
        (error: unknown) => {
          // @ inexistente não é falha de carga: mostra o aviso próprio.
          if (error instanceof ApiError && error.status === 404) return null;
          throw error;
        },
      ),
    [handle],
  );
  const { data, failed, reload } = useLoader(load);
  const [clearing, setClearing] = useState(false);
  const [busy, setBusy] = useState(false);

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
  if (data === undefined) {
    return (
      <LoadingRegion>
        <Skeleton className="h-32 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  if (data === null) return <Alert kind="warning">{t.notFound}</Alert>;

  const own = data.effective.source === "CREATOR";
  const saved = () => {
    reload();
    onChanged();
  };

  async function clear() {
    if (!data) return;
    setBusy(true);
    try {
      await api(`/admin/commission/creators/${data.creator.handle}`, {
        method: "PUT",
        body: { basisPoints: null, reason: t.clear },
      });
      toast.show({ tone: "success", title: t.cleared });
      setClearing(false);
      saved();
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card padding="lg" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h3 className="font-display text-title-sm font-bold">
          {data.creator.publicName}{" "}
          <span className="font-normal text-text-muted">@{data.creator.handle}</span>
        </h3>
        <p>{t.effective(formatBasisPoints(data.effective.basisPoints), own)}</p>
      </div>
      {canEdit ? (
        <>
          <CommissionForm
            idPrefix="creator"
            submitLabel={t.saveCreator}
            confirmTitle={t.confirmCreatorTitle}
            consequence={(basisPoints) =>
              t.confirmCreator(data.creator.handle, formatBasisPoints(basisPoints))
            }
            successMessage={t.savedCreator}
            send={(basisPoints, reason) =>
              api(`/admin/commission/creators/${data.creator.handle}`, {
                method: "PUT",
                body: { basisPoints, reason },
              })
            }
            onSaved={saved}
          />
          {own ? (
            <div>
              <Button variant="ghost" onClick={() => setClearing(true)}>
                {t.clear}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
      <RuleHistory
        caption={t.creatorHistoryTitle}
        rules={data.history}
        empty={<p className="text-sm text-text-muted">{t.noHistory}</p>}
      />
      <ConfirmDialog
        open={clearing}
        onClose={() => setClearing(false)}
        onConfirm={clear}
        title={t.confirmClearTitle}
        consequence={t.confirmClear(data.creator.handle, formatBasisPoints(globalBasisPoints))}
        confirmLabel={t.confirm}
        busy={busy}
      />
    </Card>
  );
}
