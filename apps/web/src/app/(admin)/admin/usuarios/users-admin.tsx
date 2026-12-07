"use client";

/**
 * Usuários e criadores (§4.4, ADR 0029): toda a administração busca e consulta; moderação e
 * super administrador mudam a situação, com motivo. A API confere tudo de novo.
 */
import { useCallback, useState, type FormEvent } from "react";
import {
  userStatusSchema,
  type AdminUserDetail,
  type AdminUsersResponse,
  type AdminUserSummary,
  type UserStatus,
} from "@pc/contracts";
import { AdminOnly, useAdminPermission } from "@/components/admin-only";
import { Button } from "@/components/ds/button";
import { Table, type Column } from "@/components/ds/data";
import { ConfirmDialog } from "@/components/ds/dialog";
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  Skeleton,
} from "@/components/ds/display";
import { Checkbox, FormField, Input, Select, Textarea } from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.admin.users;
const STATUSES = userStatusSchema.options;
const STATUS_TONE = { ACTIVE: "success", SUSPENDED: "warning", BANNED: "error" } as const;

interface Filters {
  q: string;
  status: UserStatus | "";
  creatorsOnly: boolean;
}

function query(filters: Filters, cursor?: string): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.status) params.set("status", filters.status);
  if (filters.creatorsOnly) params.set("creatorsOnly", "true");
  if (cursor) params.set("cursor", cursor);
  const text = params.toString();
  return `/admin/users${text ? `?${text}` : ""}`;
}

export function UsersAdmin() {
  return (
    <AdminOnly>
      <UsersBody />
    </AdminOnly>
  );
}

function UsersBody() {
  const [filters, setFilters] = useState<Filters>({ q: "", status: "", creatorsOnly: false });
  const [draft, setDraft] = useState<Filters>(filters);
  const [extra, setExtra] = useState<{ items: AdminUserSummary[]; cursor: string | null }>({
    items: [],
    cursor: null,
  });
  const [selected, setSelected] = useState<string | null>(null);

  const fetcher = useCallback(async () => {
    const page = await api<AdminUsersResponse>(query(filters));
    setExtra({ items: [], cursor: page.nextCursor });
    return page;
  }, [filters]);
  const { data, failed, reload } = useLoader(fetcher);

  async function loadMore() {
    if (!extra.cursor) return;
    const page = await api<AdminUsersResponse>(query(filters, extra.cursor));
    setExtra((prev) => ({ items: [...prev.items, ...page.items], cursor: page.nextCursor }));
  }

  function onSearch(event: FormEvent) {
    event.preventDefault();
    setSelected(null);
    setFilters(draft);
  }

  const columns: readonly Column<AdminUserSummary>[] = [
    {
      key: "name",
      header: t.name,
      cell: (row) => (
        <Button variant="ghost" onClick={() => setSelected(row.id)}>
          {row.displayName}
          {row.creator ? ` (@${row.creator.handle})` : ""}
          <span className="sr-only">, {t.open}</span>
        </Button>
      ),
    },
    { key: "email", header: t.email, cell: (row) => row.email, hideOnMobile: true },
    { key: "kind", header: t.kind, cell: (row) => t.roleLabels[row.role] },
    {
      key: "status",
      header: t.status,
      cell: (row) => <Badge tone={STATUS_TONE[row.status]}>{t.statusLabels[row.status]}</Badge>,
    },
    { key: "since", header: t.since, cell: (row) => formatDate(row.createdAt), hideOnMobile: true },
  ];

  const rows = data ? [...data.items, ...extra.items] : [];

  return (
    <div className="flex w-full max-w-5xl flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-title-md font-bold">{t.title}</h1>
        <p className="text-text-muted">{t.lead}</p>
      </div>
      <Card padding="lg">
        <form role="search" onSubmit={onSearch} className="flex flex-wrap items-end gap-4">
          <FormField id="users-q" label={t.searchLabel} hint={t.searchHint}>
            {(control) => (
              <Input
                {...control}
                value={draft.q}
                onChange={(event) => setDraft({ ...draft, q: event.target.value })}
              />
            )}
          </FormField>
          <FormField id="users-status" label={t.statusFilter}>
            {(control) => (
              <Select
                {...control}
                value={draft.status}
                onChange={(event) =>
                  setDraft({ ...draft, status: event.target.value as UserStatus | "" })
                }
              >
                <option value="">{t.allStatuses}</option>
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {t.statusLabels[status]}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
          <Checkbox
            id="users-creators"
            label={t.creatorsOnly}
            checked={draft.creatorsOnly}
            onChange={(event) => setDraft({ ...draft, creatorsOnly: event.target.checked })}
          />
          <Button type="submit">{t.search}</Button>
        </form>
      </Card>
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
          <Table
            caption={{ text: t.tableCaption }}
            rowKey={(row) => row.id}
            rows={rows}
            columns={columns}
            empty={<EmptyState title={t.empty} />}
          />
          {extra.cursor ? (
            <div>
              <Button variant="secondary" onClick={() => void loadMore()}>
                {t.more}
              </Button>
            </div>
          ) : null}
        </>
      )}
      {selected ? (
        <UserDetail
          key={selected}
          userId={selected}
          onClose={() => setSelected(null)}
          onChanged={reload}
        />
      ) : null}
    </div>
  );
}

function UserDetail({
  userId,
  onClose,
  onChanged,
}: {
  userId: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const fetcher = useCallback(() => api<AdminUserDetail>(`/admin/users/${userId}`), [userId]);
  const { data, failed, reload } = useLoader(fetcher);
  const canAct = useAdminPermission("moderation.act");

  if (failed) return <Alert kind="error">{t.loadError}</Alert>;
  if (!data) {
    return (
      <LoadingRegion>
        <Skeleton className="h-64 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  const yesNo = (value: boolean) => (value ? t.yes : t.no);

  return (
    <section aria-labelledby="user-detail-title">
      <Card padding="lg" className="flex flex-col gap-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 id="user-detail-title" className="font-display text-title-sm font-bold">
            {t.detailTitle(data.displayName)}
          </h2>
          <Button variant="secondary" onClick={onClose}>
            {t.close}
          </Button>
        </div>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-[max-content_1fr]">
          <dt className="font-medium text-text-muted">{t.email}</dt>
          <dd>{data.email}</dd>
          <dt className="font-medium text-text-muted">{t.kind}</dt>
          <dd>{t.roleLabels[data.role]}</dd>
          <dt className="font-medium text-text-muted">{t.status}</dt>
          <dd>
            <Badge tone={STATUS_TONE[data.status]}>{t.statusLabels[data.status]}</Badge>
          </dd>
          <dt className="font-medium text-text-muted">{t.emailVerified}</dt>
          <dd>{yesNo(data.emailVerified)}</dd>
          <dt className="font-medium text-text-muted">{t.twoFactor}</dt>
          <dd>{yesNo(data.twoFactorEnabled)}</dd>
          <dt className="font-medium text-text-muted">{t.openSubscriptions}</dt>
          <dd>{data.openSubscriptions}</dd>
          {data.creator ? (
            <>
              <dt className="font-medium text-text-muted">{t.creatorProfile}</dt>
              <dd>
                {data.creator.publicName} (@{data.creator.handle})
              </dd>
              <dt className="font-medium text-text-muted">{t.creatorStatus}</dt>
              <dd>{t.creatorStatusLabels[data.creator.status]}</dd>
              <dt className="font-medium text-text-muted">{t.kycApproved}</dt>
              <dd>{yesNo(data.creator.kycApproved)}</dd>
              <dt className="font-medium text-text-muted">{t.activeSubscribers}</dt>
              <dd>{data.creator.activeSubscribers}</dd>
            </>
          ) : null}
        </dl>
        <div className="flex flex-col gap-2">
          <h3 className="font-display font-bold">{t.historyTitle}</h3>
          {data.history.length === 0 ? (
            <p className="text-text-muted">{t.historyEmpty}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {data.history.map((entry) => (
                <li key={entry.at} className="text-sm">
                  <span className="font-medium">{formatDateTime(entry.at)}</span>:{" "}
                  {t.historyEntry(
                    t.statusLabels[entry.from],
                    t.statusLabels[entry.to],
                    entry.actorName ?? t.someone,
                  )}
                  . {entry.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
        {canAct ? (
          <StatusForm
            user={data}
            onSaved={() => {
              reload();
              onChanged();
            }}
          />
        ) : (
          <Alert kind="info">{t.moderatorOnly}</Alert>
        )}
      </Card>
    </section>
  );
}

function StatusForm({ user, onSaved }: { user: AdminUserDetail; onSaved: () => void }) {
  const toast = useToast();
  const options = STATUSES.filter((status) => status !== user.status);
  const [status, setStatus] = useState<UserStatus>(options[0] ?? "ACTIVE");
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      await api(`/admin/users/${user.id}/status`, { body: { status, reason } });
      toast.show({ tone: "success", title: t.saved });
      setReason("");
      setConfirming(false);
      onSaved();
    } catch (err) {
      setConfirming(false);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setConfirming(true);
      }}
    >
      <h3 className="font-display font-bold">{t.actionTitle}</h3>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <FormField id="user-new-status" label={t.newStatus}>
        {(control) => (
          <Select
            {...control}
            value={status}
            onChange={(event) => setStatus(event.target.value as UserStatus)}
          >
            {options.map((option) => (
              <option key={option} value={option}>
                {t.statusLabels[option]}
              </option>
            ))}
          </Select>
        )}
      </FormField>
      <FormField id="user-status-reason" label={t.reason} hint={t.reasonHint} required>
        {(control) => (
          <Textarea
            {...control}
            rows={3}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </FormField>
      <div>
        <Button type="submit" disabled={reason.trim().length < 10}>
          {t.apply}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => void apply()}
        title={t.confirmTitle}
        consequence={status === "ACTIVE" ? t.confirmActive : t.confirmBlock}
        confirmLabel={t.apply}
        destructive={status !== "ACTIVE"}
        busy={busy}
      />
    </form>
  );
}
