"use client";

/** Assinaturas (§4.4, ADR 0031): consulta da administração, com histórico. Só leitura. */
import { useCallback, useState, type FormEvent } from "react";
import {
  subscriptionStatusSchema,
  type AdminSubscription,
  type AdminSubscriptionDetail,
  type AdminSubscriptionsResponse,
  type SubscriptionStatusValue,
} from "@pc/contracts";
import { AdminOnly } from "@/components/admin-only";
import { Button } from "@/components/ds/button";
import { Table, type Column } from "@/components/ds/data";
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  Skeleton,
} from "@/components/ds/display";
import { FormField, Input, Select } from "@/components/ds/form";
import { api } from "@/lib/api";
import { formatBRL, formatDate, formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.admin.subscriptions;
const STATUS = MESSAGES.subscription.status;
const STATUSES = subscriptionStatusSchema.options;
const PAYMENT_STATUS = MESSAGES.subscription.paymentStatus;
const METHODS = MESSAGES.checkout.methods;

interface Filters {
  q: string;
  status: SubscriptionStatusValue | "";
}

function query(filters: Filters, cursor?: string): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.status) params.set("status", filters.status);
  if (cursor) params.set("cursor", cursor);
  const text = params.toString();
  return `/admin/subscriptions${text ? `?${text}` : ""}`;
}

export function SubscriptionsAdmin() {
  return (
    <AdminOnly>
      <Body />
    </AdminOnly>
  );
}

function Body() {
  const [filters, setFilters] = useState<Filters>({ q: "", status: "" });
  const [draft, setDraft] = useState<Filters>(filters);
  const [extra, setExtra] = useState<{ items: AdminSubscription[]; cursor: string | null }>({
    items: [],
    cursor: null,
  });
  const [selected, setSelected] = useState<string | null>(null);

  const fetcher = useCallback(async () => {
    const page = await api<AdminSubscriptionsResponse>(query(filters));
    setExtra({ items: [], cursor: page.nextCursor });
    return page;
  }, [filters]);
  const { data, failed, reload } = useLoader(fetcher);

  async function loadMore() {
    if (!extra.cursor) return;
    const page = await api<AdminSubscriptionsResponse>(query(filters, extra.cursor));
    setExtra((prev) => ({ items: [...prev.items, ...page.items], cursor: page.nextCursor }));
  }

  function onSearch(event: FormEvent) {
    event.preventDefault();
    setSelected(null);
    setFilters(draft);
  }

  const columns: readonly Column<AdminSubscription>[] = [
    {
      key: "subscriber",
      header: t.subscriber,
      cell: (row) => (
        <Button variant="ghost" onClick={() => setSelected(row.id)}>
          {row.subscriber.displayName}
          <span className="sr-only">, {t.open}</span>
        </Button>
      ),
    },
    { key: "creator", header: t.creator, cell: (row) => `@${row.creator.handle}` },
    { key: "plan", header: t.plan, cell: (row) => row.planName, hideOnMobile: true },
    {
      key: "amount",
      header: t.amount,
      align: "end",
      cell: (row) => `${formatBRL(row.amountCents)}${row.isTest ? ` (${t.test})` : ""}`,
    },
    { key: "status", header: t.status, cell: (row) => <Badge>{STATUS[row.status]}</Badge> },
    {
      key: "periodEnd",
      header: t.periodEnd,
      hideOnMobile: true,
      cell: (row) => (row.currentPeriodEnd ? formatDate(row.currentPeriodEnd) : "—"),
    },
  ];

  return (
    <div className="flex w-full max-w-5xl flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-title-md font-bold">{t.title}</h1>
        <p className="text-text-muted">{t.lead}</p>
      </div>
      <Card padding="lg">
        <form role="search" onSubmit={onSearch} className="flex flex-wrap items-end gap-4">
          <FormField id="subs-q" label={t.searchLabel} hint={t.searchHint}>
            {(control) => (
              <Input
                {...control}
                value={draft.q}
                onChange={(event) => setDraft({ ...draft, q: event.target.value })}
              />
            )}
          </FormField>
          <FormField id="subs-status" label={t.statusFilter}>
            {(control) => (
              <Select
                {...control}
                value={draft.status}
                onChange={(event) =>
                  setDraft({ ...draft, status: event.target.value as SubscriptionStatusValue | "" })
                }
              >
                <option value="">{t.allStatuses}</option>
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {STATUS[status]}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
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
            rows={[...data.items, ...extra.items]}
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
      {selected ? <Detail key={selected} id={selected} onClose={() => setSelected(null)} /> : null}
    </div>
  );
}

function Detail({ id, onClose }: { id: string; onClose: () => void }) {
  const fetcher = useCallback(
    () => api<AdminSubscriptionDetail>(`/admin/subscriptions/${id}`),
    [id],
  );
  const { data, failed } = useLoader(fetcher);
  if (failed) return <Alert kind="error">{t.loadError}</Alert>;
  if (!data) {
    return (
      <LoadingRegion>
        <Skeleton className="h-48 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  return (
    <section aria-labelledby="sub-detail-title">
      <Card padding="lg" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 id="sub-detail-title" className="font-display text-title-sm font-bold">
            {t.detailTitle(data.planName, data.creator.handle)}
          </h2>
          <Button variant="secondary" onClick={onClose}>
            {t.close}
          </Button>
        </div>
        <p>
          {data.subscriber.displayName} ({data.subscriber.email}) · {formatBRL(data.amountCents)} ·{" "}
          {STATUS[data.status]}
        </p>
        <div className="flex flex-col gap-2">
          <h3 className="font-display font-bold">{t.eventsTitle}</h3>
          <ol className="flex flex-col gap-1 text-sm">
            {data.events.map((event, index) => (
              <li key={`${event.occurredAt}-${index}`}>
                <span className="font-medium">{formatDateTime(event.occurredAt)}</span>:{" "}
                {t.event(
                  event.from ? STATUS[event.from] : t.created,
                  STATUS[event.to],
                  t.sources[event.source],
                )}
                . {event.reason}
              </li>
            ))}
          </ol>
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="font-display font-bold">{t.paymentsTitle}</h3>
          {data.payments.length === 0 ? (
            <p className="text-text-muted">{t.noPayments}</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {data.payments.map((payment) => (
                <li key={payment.id}>
                  {formatDateTime(payment.createdAt)}:{" "}
                  {METHODS[payment.method as keyof typeof METHODS] ?? payment.method},{" "}
                  {formatBRL(payment.amountCents)},{" "}
                  {PAYMENT_STATUS[payment.status as keyof typeof PAYMENT_STATUS] ?? payment.status}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </section>
  );
}
