"use client";

/** Auditoria somente leitura (§4.4, ADR 0032): só super administrador. */
import { useCallback, useState, type FormEvent } from "react";
import type { AuditEntry, AuditResponse } from "@pc/contracts";
import { AdminOnly, useAdminPermission } from "@/components/admin-only";
import { Button } from "@/components/ds/button";
import { Table, type Column } from "@/components/ds/data";
import {
  Alert,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  Skeleton,
} from "@/components/ds/display";
import { FormField, Input } from "@/components/ds/form";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.admin.audit;

interface Filters {
  action: string;
  actorEmail: string;
  resourceId: string;
}

function query(filters: Filters, cursor?: string): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value.trim()) params.set(key, value.trim());
  }
  if (cursor) params.set("cursor", cursor);
  const text = params.toString();
  return `/admin/audit${text ? `?${text}` : ""}`;
}

export function AuditAdmin() {
  return (
    <AdminOnly>
      <div className="flex w-full max-w-6xl flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-title-md font-bold">{t.title}</h1>
          <p className="text-text-muted">{t.lead}</p>
        </div>
        <Gate />
      </div>
    </AdminOnly>
  );
}

function Gate() {
  const allowed = useAdminPermission("settings.manage");
  if (!allowed) return <Alert kind="info">{t.superAdminOnly}</Alert>;
  return <AuditList />;
}

function Changes({ entry }: { entry: AuditEntry }) {
  if (entry.before === null && entry.after === null) return null;
  return (
    <details>
      <summary className="cursor-pointer font-medium text-brand">{t.changes}</summary>
      <dl className="mt-2 flex flex-col gap-1 text-xs">
        {entry.before !== null ? (
          <>
            <dt className="font-semibold">{t.before}</dt>
            <dd>
              <pre className="whitespace-pre-wrap break-all">
                {JSON.stringify(entry.before, null, 1)}
              </pre>
            </dd>
          </>
        ) : null}
        {entry.after !== null ? (
          <>
            <dt className="font-semibold">{t.after}</dt>
            <dd>
              <pre className="whitespace-pre-wrap break-all">
                {JSON.stringify(entry.after, null, 1)}
              </pre>
            </dd>
          </>
        ) : null}
      </dl>
    </details>
  );
}

const columns: readonly Column<AuditEntry>[] = [
  { key: "when", header: t.when, cell: (row) => formatDateTime(row.createdAt) },
  {
    key: "who",
    header: t.who,
    cell: (row) => (
      <span className="flex flex-col">
        <span>
          {row.actor ? row.actor.displayName : row.actorType === "SYSTEM" ? t.system : t.visitor}
        </span>
        {row.actor ? <span className="text-xs text-text-muted">{row.actor.email}</span> : null}
        {row.ipAddress ? (
          <span className="text-xs text-text-muted">{t.origin(row.ipAddress)}</span>
        ) : null}
      </span>
    ),
  },
  { key: "what", header: t.what, cell: (row) => <code>{row.action}</code> },
  {
    key: "target",
    header: t.target,
    hideOnMobile: true,
    cell: (row) =>
      row.resourceType ? (
        <span className="flex flex-col">
          <span>{row.resourceType}</span>
          <span className="text-xs break-all text-text-muted">{row.resourceId}</span>
        </span>
      ) : null,
  },
  { key: "details", header: t.details, cell: (row) => <Changes entry={row} /> },
];

function AuditList() {
  const empty: Filters = { action: "", actorEmail: "", resourceId: "" };
  const [filters, setFilters] = useState<Filters>(empty);
  const [draft, setDraft] = useState<Filters>(empty);
  const [extra, setExtra] = useState<{ items: AuditEntry[]; cursor: string | null }>({
    items: [],
    cursor: null,
  });

  const fetcher = useCallback(async () => {
    const page = await api<AuditResponse>(query(filters));
    setExtra({ items: [], cursor: page.nextCursor });
    return page;
  }, [filters]);
  const { data, failed, reload } = useLoader(fetcher);

  async function loadMore() {
    if (!extra.cursor) return;
    const page = await api<AuditResponse>(query(filters, extra.cursor));
    setExtra((prev) => ({ items: [...prev.items, ...page.items], cursor: page.nextCursor }));
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFilters(draft);
  }

  const field = (key: keyof Filters) => ({
    value: draft[key],
    onChange: (event: { target: { value: string } }) =>
      setDraft({ ...draft, [key]: event.target.value }),
  });

  return (
    <>
      <Card padding="lg">
        <form role="search" onSubmit={onSubmit} className="flex flex-wrap items-end gap-4">
          <FormField id="audit-action" label={t.action} hint={t.actionHint}>
            {(control) => <Input {...control} {...field("action")} />}
          </FormField>
          <FormField id="audit-actor" label={t.actorEmail}>
            {(control) => <Input {...control} type="email" {...field("actorEmail")} />}
          </FormField>
          <FormField id="audit-resource" label={t.resourceId}>
            {(control) => <Input {...control} {...field("resourceId")} />}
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
          <Skeleton className="h-64 w-full rounded-lg" />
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
    </>
  );
}
