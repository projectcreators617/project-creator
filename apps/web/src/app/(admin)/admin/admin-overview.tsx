"use client";

/** Visão geral da administração (§12, ADR 0032): métricas globais ou de um criador. */
import { useCallback, useState, type FormEvent } from "react";
import { formatBRL, formatBasisPoints, type AdminMetrics } from "@pc/contracts";
import { AdminOnly } from "@/components/admin-only";
import { Button } from "@/components/ds/button";
import {
  Alert,
  Card,
  ErrorState,
  LoadingRegion,
  Skeleton,
  StatCard,
} from "@/components/ds/display";
import { Checkbox, FormField, Input, Select } from "@/components/ds/form";
import { api, ApiError } from "@/lib/api";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.admin.overview;
const PERIODS = [7, 30, 90] as const;

interface Filters {
  days: (typeof PERIODS)[number];
  creator: string;
  includeTest: boolean;
}

export function AdminOverview() {
  return (
    <AdminOnly>
      <Overview />
    </AdminOnly>
  );
}

function Overview() {
  const [filters, setFilters] = useState<Filters>({ days: 30, creator: "", includeTest: false });
  const [draft, setDraft] = useState<Filters>(filters);
  const fetcher = useCallback(() => {
    const params = new URLSearchParams({
      days: String(filters.days),
      includeTest: String(filters.includeTest),
    });
    if (filters.creator.trim()) params.set("creator", filters.creator.trim());
    return api<AdminMetrics>(`/admin/metrics?${params.toString()}`);
  }, [filters]);
  const { data, failed, error, reload } = useLoaderWithError(fetcher);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFilters(draft);
  }

  const money = (cents: number) => formatBRL(cents);

  return (
    <div className="flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-title-md font-bold">{t.title}</h1>
        <p className="text-text-muted">{t.lead}</p>
      </div>
      <Card padding="lg">
        <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-4">
          <FormField id="ov-period" label={t.period}>
            {(control) => (
              <Select
                {...control}
                value={draft.days}
                onChange={(event) =>
                  setDraft({ ...draft, days: Number(event.target.value) as Filters["days"] })
                }
              >
                {PERIODS.map((days) => (
                  <option key={days} value={days}>
                    {t.days(days)}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
          <FormField id="ov-creator" label={t.creator} hint={t.creatorHint}>
            {(control) => (
              <Input
                {...control}
                value={draft.creator}
                onChange={(event) => setDraft({ ...draft, creator: event.target.value })}
              />
            )}
          </FormField>
          <Checkbox
            id="ov-test"
            label={t.includeTest}
            checked={draft.includeTest}
            onChange={(event) => setDraft({ ...draft, includeTest: event.target.checked })}
          />
          <Button type="submit">{t.apply}</Button>
        </form>
      </Card>
      {failed ? (
        error === 404 ? (
          <Alert kind="error">{t.notFound}</Alert>
        ) : (
          <ErrorState
            title={t.loadError}
            action={
              <Button variant="secondary" onClick={reload}>
                {MESSAGES.common.retry}
              </Button>
            }
          />
        )
      ) : !data ? (
        <LoadingRegion>
          <Skeleton className="h-64 w-full rounded-lg" />
        </LoadingRegion>
      ) : (
        <section aria-labelledby="ov-scope" className="flex flex-col gap-4">
          <h2 id="ov-scope" className="font-display text-title-sm font-bold">
            {data.creator ? t.of(data.creator.publicName, data.creator.handle) : t.global} ·{" "}
            {t.days(data.days)}
          </h2>
          {data.includesTest ? <Alert kind="warning">{t.testNote}</Alert> : null}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label={t.active} value={data.activeSubscribers} />
            <StatCard label={t.newSubs} value={data.newSubscriptions} />
            <StatCard label={t.cancellations} value={data.cancellations} />
            <StatCard
              label={t.churn}
              value={
                data.monthlyChurnBasisPoints === null
                  ? t.none
                  : formatBasisPoints(data.monthlyChurnBasisPoints)
              }
            />
            <StatCard label={t.mrr} value={money(data.mrrCents)} />
            <StatCard label={t.gmv} value={money(data.gmvCents)} />
            <StatCard label={t.creatorNet} value={money(data.creatorNetCents)} />
            <StatCard label={t.platformRevenue} value={money(data.platformRevenueCents)} />
            <StatCard
              label={t.arpu}
              value={data.arpuCents === null ? t.none : money(data.arpuCents)}
            />
            {data.activeCreators !== null ? (
              <StatCard label={t.activeCreators} value={data.activeCreators} />
            ) : null}
            {data.newUsers !== null ? <StatCard label={t.newUsers} value={data.newUsers} /> : null}
          </div>
        </section>
      )}
    </div>
  );
}

/** useLoader guardando o status HTTP do erro (404 = criador não encontrado). */
function useLoaderWithError<T>(fetcher: () => Promise<T>) {
  const [status, setStatus] = useState<number | null>(null);
  const wrapped = useCallback(async () => {
    try {
      const result = await fetcher();
      setStatus(null);
      return result;
    } catch (failure) {
      setStatus(failure instanceof ApiError ? failure.status : null);
      throw failure;
    }
  }, [fetcher]);
  const state = useLoader(wrapped);
  return { ...state, error: status };
}
