"use client";

import Link from "next/link";
import { useState } from "react";
import type { OwnCreatorProfile, OwnPlan, OwnPlansResponse } from "@pc/contracts";
import { formatBasisPoints, formatBRL, percentOfCents, subtractCents } from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import { ConfirmDialog } from "@/components/ds/dialog";
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  MoneyDisplay,
  Skeleton,
} from "@/components/ds/display";
import { IconCheck } from "@/components/ds/icons";
import { useToast } from "@/components/ds/toast";
import { CreatorOnly } from "@/components/creator-only";
import { api, errorMessage } from "@/lib/api";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.plans;

const loadPlans = () => api<OwnPlansResponse>("/me/plans");

export function PlansList() {
  return (
    <CreatorOnly>
      {(profile) => (
        <div className="flex w-full max-w-4xl flex-col gap-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-2">
              <h1 className="font-display text-title-md font-bold">{t.title}</h1>
              <p className="text-text-muted">{t.lead}</p>
            </div>
            <ButtonLink href="/criador/planos/novo">{t.newPlan}</ButtonLink>
          </div>
          <Plans profile={profile} />
        </div>
      )}
    </CreatorOnly>
  );
}

function Plans({ profile }: { profile: OwnCreatorProfile }) {
  const toast = useToast();
  const { data, failed, reload } = useLoader(loadPlans);
  const [deactivating, setDeactivating] = useState<OwnPlan | null>(null);
  const [busy, setBusy] = useState(false);

  async function setStatus(plan: OwnPlan, action: "activate" | "deactivate") {
    setBusy(true);
    try {
      await api(`/me/plans/${plan.id}/${action}`, { method: "POST" });
      toast.show({ tone: "success", title: action === "activate" ? t.activated : t.deactivated });
      setDeactivating(null);
      reload();
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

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
        <Skeleton className="h-48 w-full rounded-lg" />
      </LoadingRegion>
    );
  }

  const { plans, limits, commission } = data;
  const active = plans.filter((plan) => plan.status === "ACTIVE").length;
  const sellable = profile.status === "ACTIVE" && profile.kycApproved;

  return (
    <>
      {!sellable && plans.length > 0 ? (
        <Alert kind="info">
          {t.notSellable}{" "}
          {profile.kycApproved ? null : (
            <Link href="/criador/verificacao" className="font-semibold text-brand underline">
              {t.verifyIdentity}
            </Link>
          )}
        </Alert>
      ) : null}
      <p className="text-sm text-text-muted">
        {t.limits(
          active,
          limits.maxActivePlans,
          formatBRL(limits.priceMinCents),
          formatBRL(limits.priceMaxCents),
        )}
      </p>
      <p className="text-sm text-text-muted">
        {t.commissionNote(formatBasisPoints(commission.basisPoints))}
      </p>
      {plans.length === 0 ? (
        <EmptyState
          title={t.empty}
          description={t.emptyHint}
          action={<ButtonLink href="/criador/planos/novo">{t.newPlan}</ButtonLink>}
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {plans.map((plan) => (
            <li key={plan.id}>
              <Card padding="lg" className="flex h-full flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-display text-title-sm font-bold">{plan.name}</h2>
                  <Badge tone={plan.status === "ACTIVE" ? "success" : "neutral"}>
                    {t.status[plan.status]}
                  </Badge>
                </div>
                <MoneyDisplay cents={plan.price.amountCents} suffix={t.perMonth} size="lg" />
                <p className="text-sm text-text-muted">
                  {t.netBeforeFee(
                    formatBRL(
                      subtractCents(
                        plan.price.amountCents,
                        percentOfCents(plan.price.amountCents, commission.basisPoints),
                      ),
                    ),
                  )}
                </p>
                {plan.description ? <p className="text-text-muted">{plan.description}</p> : null}
                {plan.benefits.length > 0 ? (
                  <ul aria-label={t.benefitsLabel(plan.name)} className="flex flex-col gap-1.5">
                    {plan.benefits.map((benefit, index) => (
                      <li key={index} className="flex gap-2 text-sm">
                        <IconCheck size={18} className="mt-0.5 shrink-0 text-success" />
                        {benefit}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="mt-auto flex flex-wrap gap-2 pt-2">
                  <ButtonLink
                    href={`/criador/planos/${plan.id}`}
                    variant="secondary"
                    size="sm"
                    aria-label={t.edit(plan.name)}
                  >
                    {t.editShort}
                  </ButtonLink>
                  {plan.status === "ACTIVE" ? (
                    <Button variant="ghost" size="sm" onClick={() => setDeactivating(plan)}>
                      {t.deactivate(plan.name)}
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={busy}
                      onClick={() => setStatus(plan, "activate")}
                    >
                      {t.activate(plan.name)}
                    </Button>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={deactivating !== null}
        onClose={() => setDeactivating(null)}
        onConfirm={() => (deactivating ? setStatus(deactivating, "deactivate") : undefined)}
        title={t.deactivateTitle}
        consequence={t.deactivateBody}
        confirmLabel={t.deactivateConfirm}
        busy={busy}
      />
    </>
  );
}
