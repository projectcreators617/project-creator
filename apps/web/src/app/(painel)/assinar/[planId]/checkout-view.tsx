"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import type { CheckoutSummary, PaymentMethodValue, SubscriptionDetail } from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import {
  Alert,
  Card,
  ErrorState,
  LoadingRegion,
  MoneyDisplay,
  Skeleton,
} from "@/components/ds/display";
import { IconCheck } from "@/components/ds/icons";
import { RadioGroup } from "@/components/ds/form";
import { SignedIn } from "@/components/signed-in";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatBRL, formatDate } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.checkout;

type Loaded = { kind: "ok"; summary: CheckoutSummary } | { kind: "notFound" };

/** Checkout (§4.1). O que vale é o que a API confirma: esta tela só pede e mostra. */
export function CheckoutView({ planId }: { planId: string }) {
  return (
    <SignedIn>
      {() => (
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <h1 className="font-display text-title-md font-bold">{t.title}</h1>
          <CheckoutLoader planId={planId} />
        </div>
      )}
    </SignedIn>
  );
}

function CheckoutLoader({ planId }: { planId: string }) {
  const load = useCallback(
    () =>
      api<CheckoutSummary>(`/checkout/plans/${encodeURIComponent(planId)}`).then(
        (summary): Loaded => ({ kind: "ok", summary }),
        (error: unknown) => {
          // Plano inexistente, fora de venda ou id malformado: a mesma resposta.
          if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
            return { kind: "notFound" } satisfies Loaded;
          }
          throw error;
        },
      ),
    [planId],
  );
  const { data, failed, reload } = useLoader(load);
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
  if (!data) {
    return (
      <LoadingRegion>
        <Skeleton className="h-96 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  if (data.kind === "notFound") return <ErrorState title={t.notFound} />;
  return <Checkout summary={data.summary} />;
}

function Checkout({ summary }: { summary: CheckoutSummary }) {
  const router = useRouter();
  const { plan, creator, policy } = summary;
  const [method, setMethod] = useState<PaymentMethodValue>("PIX");
  const [cardToken, setCardToken] = useState(summary.sandboxCards?.[0]?.token ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Uma chave por tentativa nesta tela: clicar duas vezes não cria duas cobranças.
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  const cardAvailable = summary.sandboxCards !== null;
  const canPay = summary.blocker === null && (method === "PIX" || cardAvailable);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const created = await api<SubscriptionDetail>("/checkout", {
        body: { planId: plan.id, method, ...(method === "CARD" ? { cardToken } : {}) },
        idempotencyKey,
      });
      router.push(`/conta/assinaturas/${created.id}`);
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-text-muted">{t.lead(creator.publicName)}</p>
      {summary.blocker ? (
        <Alert kind={summary.blocker === "exists" ? "info" : "warning"}>
          {t.blocked[summary.blocker]}{" "}
          {summary.existingSubscriptionId ? (
            <ButtonLink
              href={`/conta/assinaturas/${summary.existingSubscriptionId}`}
              variant="ghost"
              size="sm"
            >
              {t.seeSubscription}
            </ButtonLink>
          ) : null}
        </Alert>
      ) : null}

      <Card padding="lg" className="flex flex-col gap-4">
        <h2 className="font-display text-title-sm font-bold">{t.summaryTitle}</h2>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-caption text-text-muted">{t.planLabel}</dt>
            <dd className="font-semibold">{plan.name}</dd>
          </div>
          <div>
            <dt className="text-caption text-text-muted">{t.creatorLabel}</dt>
            <dd className="font-semibold">
              {creator.publicName} <span className="text-text-muted">@{creator.handle}</span>
            </dd>
          </div>
          <div>
            <dt className="text-caption text-text-muted">{t.priceLabel}</dt>
            <dd>
              <MoneyDisplay cents={plan.priceCents} suffix={MESSAGES.plans.perMonth} size="lg" />
            </dd>
          </div>
          <div>
            <dt className="text-caption text-text-muted">{t.intervalLabel}</dt>
            <dd className="font-semibold">{t.interval[plan.interval]}</dd>
          </div>
        </dl>
        <p className="text-sm text-text-muted">{t.nextCharge(formatDate(summary.nextChargeAt))}</p>
        {plan.benefits.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">{t.benefits}</h3>
            <ul className="flex flex-col gap-1.5">
              {plan.benefits.map((benefit, index) => (
                <li key={index} className="flex gap-2 text-sm">
                  <IconCheck size={18} className="mt-0.5 shrink-0 text-success" />
                  {benefit}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>

      <Card padding="lg" className="flex flex-col gap-3">
        <h2 className="font-display text-title-sm font-bold">{t.policyTitle}</h2>
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
          <li>{t.policyStart}</li>
          <li>{t.policyCancel}</li>
          <li>{t.policyRefund(policy.firstChargeRefundDays)}</li>
          <li>{t.policyPix(policy.pixExpiryHours)}</li>
        </ul>
      </Card>

      {summary.blocker === null ? (
        <Card padding="lg" className="flex flex-col gap-5">
          <RadioGroup
            name="checkout-method"
            legend={t.methodLegend}
            value={method}
            onChange={(value) => setMethod(value === "CARD" ? "CARD" : "PIX")}
            options={summary.methods.map((value) => ({
              value,
              label: t.methods[value],
              hint: t.methodHints[value],
            }))}
          />
          {method === "CARD" ? (
            summary.sandboxCards ? (
              <RadioGroup
                name="checkout-sandbox-card"
                legend={t.sandboxCardLegend}
                value={cardToken}
                onChange={setCardToken}
                options={summary.sandboxCards.map((card) => ({
                  value: card.token,
                  label: t.sandboxCards[card.outcome],
                }))}
              />
            ) : (
              <Alert kind="info">{t.cardUnavailable}</Alert>
            )
          ) : null}
          {method === "CARD" && summary.sandboxCards ? (
            <p className="text-sm text-text-muted">{t.sandboxCardHint}</p>
          ) : null}
          {error ? <Alert kind="error">{error}</Alert> : null}
          <div>
            <Button onClick={submit} loading={busy} disabled={!canPay}>
              {t.submit(formatBRL(plan.priceCents))}
            </Button>
          </div>
        </Card>
      ) : null}

      <div>
        <ButtonLink href={`/@${creator.handle}`} variant="ghost" size="sm">
          {t.backToProfile}
        </ButtonLink>
      </div>
    </div>
  );
}
