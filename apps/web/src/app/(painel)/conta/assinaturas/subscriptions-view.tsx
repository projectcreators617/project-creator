"use client";

import { useState } from "react";
import type { OwnSubscriptionsResponse, SubscriptionDetail } from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  MoneyDisplay,
  Skeleton,
} from "@/components/ds/display";
import { SignedIn } from "@/components/signed-in";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";
import { SubscriptionActions } from "./subscription-actions";
import { STATUS_TONE } from "./subscription-status";

const t = MESSAGES.subscription;

const loadSubscriptions = () => api<OwnSubscriptionsResponse>("/me/subscriptions");

/** Assinaturas do usuário: abertas primeiro, depois as que já terminaram. */
export function SubscriptionsView() {
  return (
    <SignedIn>
      {() => (
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <h1 className="font-display text-title-md font-bold">{t.list.title}</h1>
          <SubscriptionsLoader />
        </div>
      )}
    </SignedIn>
  );
}

function SubscriptionsLoader() {
  const { data, failed, reload } = useLoader(loadSubscriptions);
  // Depois de cancelar ou reativar, a linha mostra a resposta da API sem recarregar a lista.
  const [changed, setChanged] = useState<Record<string, SubscriptionDetail>>({});

  if (failed && !data) {
    return (
      <ErrorState
        title={t.list.loadError}
        action={
          <Button variant="secondary" onClick={reload}>
            {MESSAGES.common.retry}
          </Button>
        }
      />
    );
  }
  if (!data) {
    return (
      <LoadingRegion>
        <Skeleton className="h-32 w-full rounded-lg" />
        <Skeleton className="h-32 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  if (data.subscriptions.length === 0) {
    return (
      <EmptyState
        title={t.list.empty}
        description={t.list.emptyBody}
        action={
          <ButtonLink href="/explorar" variant="secondary">
            {t.list.explore}
          </ButtonLink>
        }
      />
    );
  }
  return (
    <ul className="flex flex-col gap-4">
      {data.subscriptions.map((item) => {
        const subscription = changed[item.id] ?? item;
        return (
          <li key={subscription.id}>
            <SubscriptionRow
              subscription={subscription}
              onChanged={(next) => setChanged((prev) => ({ ...prev, [next.id]: next }))}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** Linha da lista: o que o assinante precisa saber de relance sobre a data. */
function periodLine(subscription: SubscriptionDetail): string | null {
  const end = subscription.currentPeriodEnd;
  if (!end) return null;
  switch (subscription.status) {
    case "ACTIVE":
      return t.nextCharge(formatDate(end));
    case "PAST_DUE":
      return subscription.graceEndsAt ? t.pastDueBody(formatDate(subscription.graceEndsAt)) : null;
    case "CANCELED_AT_PERIOD_END":
      return t.accessUntil(formatDate(end));
    case "EXPIRED":
      return t.endedOn(formatDate(end));
    default:
      return null;
  }
}

function SubscriptionRow({
  subscription,
  onChanged,
}: {
  subscription: SubscriptionDetail;
  onChanged: (next: SubscriptionDetail) => void;
}) {
  const line = periodLine(subscription);
  return (
    <Card padding="lg" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="font-display text-title-sm font-bold">
          {t.planOf(subscription.plan.name, subscription.creator.publicName)}
        </h2>
        <Badge tone={STATUS_TONE[subscription.status]}>{t.status[subscription.status]}</Badge>
      </div>
      <MoneyDisplay cents={subscription.amountCents} suffix={MESSAGES.plans.perMonth} />
      {line ? <p className="text-sm text-text-muted">{line}</p> : null}
      <div className="flex flex-wrap gap-2">
        <ButtonLink href={`/conta/assinaturas/${subscription.id}`} variant="secondary" size="sm">
          {t.details}
        </ButtonLink>
        <SubscriptionActions subscription={subscription} onChanged={onChanged} />
      </div>
    </Card>
  );
}
