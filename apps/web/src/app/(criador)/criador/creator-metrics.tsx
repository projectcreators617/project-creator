"use client";

import { useCallback, useState } from "react";
import { formatBRL, type CreatorMetrics } from "@pc/contracts";
import { Button } from "@/components/ds/button";
import { BarChart } from "@/components/ds/data";
import { Card, ErrorState, LoadingRegion, Skeleton, StatCard } from "@/components/ds/display";
import { FormField, Select } from "@/components/ds/form";
import { api } from "@/lib/api";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.payouts.metrics;
const PERIODS = ["7", "30", "90"] as const;
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function monthLabel(month: string): string {
  const [year = "", number = "1"] = month.split("-");
  return `${MONTHS[Number(number) - 1] ?? number}/${year.slice(2)}`;
}

/** Visão geral do criador (§4.2): assinantes, receita e crescimento no período escolhido. */
export function CreatorMetricsPanel() {
  const [days, setDays] = useState<(typeof PERIODS)[number]>("30");
  const fetcher = useCallback(
    () => api<CreatorMetrics>(`/me/creator/metrics?days=${days}`),
    [days],
  );
  const { data, failed, reload } = useLoader(fetcher);
  return (
    <Card padding="lg" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="font-display text-title-sm font-bold">{t.title}</h2>
        <FormField id="metrics-period" label={t.period}>
          {(control) => (
            <Select
              {...control}
              value={days}
              onChange={(event) => setDays(event.target.value as (typeof PERIODS)[number])}
            >
              {PERIODS.map((value) => (
                <option key={value} value={value}>
                  {t.periods[value]}
                </option>
              ))}
            </Select>
          )}
        </FormField>
      </div>
      {failed && !data ? (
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
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label={t.active} value={data.activeSubscribers} />
            <StatCard label={t.new} value={data.newSubscribers} />
            <StatCard label={t.canceled} value={data.canceledSubscribers} />
            <StatCard label={t.posts} value={data.publishedPosts} />
            <StatCard label={t.gross} value={formatBRL(data.grossCents)} />
            <StatCard label={t.fees} value={formatBRL(data.feesCents)} />
            <StatCard label={t.commission} value={formatBRL(data.commissionCents)} />
            <StatCard label={t.net} value={formatBRL(data.netCents)} />
          </div>
          {data.returnedCents > 0 ? (
            <p className="text-sm text-text-muted">
              {t.returned}: {formatBRL(data.returnedCents)}
            </p>
          ) : null}
          <BarChart
            title={t.growthTitle}
            description={t.growthDescription}
            data={data.growth.map((point) => ({
              label: monthLabel(point.month),
              value: point.subscribers,
            }))}
          />
          {data.includesTest ? (
            <p className="text-caption text-text-muted">{t.includesTest}</p>
          ) : null}
        </>
      )}
    </Card>
  );
}
