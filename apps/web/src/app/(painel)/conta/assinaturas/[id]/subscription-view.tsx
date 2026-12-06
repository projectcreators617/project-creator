"use client";

import { useCallback, useEffect, useState } from "react";
import type { SandboxScenarioValue, SubscriptionDetail } from "@pc/contracts";
import { formatBRL } from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import { ConfirmDialog } from "@/components/ds/dialog";
import {
  Alert,
  Badge,
  Card,
  ErrorState,
  LoadingRegion,
  MoneyDisplay,
  Skeleton,
} from "@/components/ds/display";
import { FormField, Textarea } from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { SignedIn } from "@/components/signed-in";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";
import { SubscriptionActions } from "../subscription-actions";
import { STATUS_TONE } from "../subscription-status";

const t = MESSAGES.subscription;

/** Enquanto a cobrança está pendente, pergunta de novo à API neste intervalo. */
const POLL_MS = 3_000;
/** Depois de uma simulação, acompanha a assinatura por este tempo. */
const WATCH_MS = 30_000;

type Loaded = { kind: "ok"; subscription: SubscriptionDetail } | { kind: "notFound" };

/**
 * Acompanhamento da assinatura: checkout, renovação, atraso e cancelamento. O estado vem sempre da API, que
 * só muda com a confirmação do provedor: a tela nunca "ativa" nada sozinha.
 */
export function SubscriptionView({ id }: { id: string }) {
  return (
    <SignedIn>
      {() => (
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <h1 className="font-display text-title-md font-bold">{t.title}</h1>
          <SubscriptionLoader id={id} />
        </div>
      )}
    </SignedIn>
  );
}

function SubscriptionLoader({ id }: { id: string }) {
  const load = useCallback(
    () =>
      api<SubscriptionDetail>(`/me/subscriptions/${encodeURIComponent(id)}`).then(
        (subscription): Loaded => ({ kind: "ok", subscription }),
        (error: unknown) => {
          if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
            return { kind: "notFound" } satisfies Loaded;
          }
          throw error;
        },
      ),
    [id],
  );
  const { data, failed, reload } = useLoader(load);
  // Enquanto há cobrança pendente com a página aberta, a confirmação aparece sozinha. Depois
  // de uma simulação, a página também acompanha por um tempo (o aviso passa pela fila).
  const pending = data?.kind === "ok" && data.subscription.payment?.status === "PENDING";
  const [watchUntil, setWatchUntil] = useState(0);
  const watching = pending || watchUntil > 0;

  useEffect(() => {
    if (!watching) return;
    const timer = window.setInterval(() => {
      if (watchUntil > 0 && Date.now() > watchUntil) setWatchUntil(0);
      reload();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [watching, watchUntil, reload]);

  const changed = useCallback(() => {
    setWatchUntil(Date.now() + WATCH_MS);
    reload();
  }, [reload]);

  if (failed && !data) {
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
        <Skeleton className="h-72 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  if (data.kind === "notFound") return <ErrorState title={t.notFound} />;
  return <Subscription subscription={data.subscription} onChanged={changed} />;
}

function Subscription({
  subscription,
  onChanged,
}: {
  subscription: SubscriptionDetail;
  onChanged: () => void;
}) {
  const { payment, creator, plan } = subscription;
  // Primeira cobrança, renovação antecipada (Pix) ou cobrança do atraso: todas pagáveis aqui.
  const pendingPayment = payment?.status === "PENDING" ? payment : null;
  const end = subscription.currentPeriodEnd ? formatDate(subscription.currentPeriodEnd) : null;
  return (
    <div className="flex flex-col gap-6">
      <Card padding="lg" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="font-display text-title-sm font-bold">
            {t.planOf(plan.name, creator.publicName)}
          </h2>
          <Badge tone={STATUS_TONE[subscription.status]}>{t.status[subscription.status]}</Badge>
        </div>
        <MoneyDisplay cents={subscription.amountCents} suffix={MESSAGES.plans.perMonth} />
        <p className="text-sm text-text-muted">
          {MESSAGES.checkout.methods[subscription.method]}
          {payment ? ` · ${t.paymentStatus[payment.status]}` : null}
        </p>
        <div className="flex flex-wrap gap-2">
          <SubscriptionActions subscription={subscription} onChanged={onChanged} />
          {subscription.refundableUntil ? (
            <RefundRequest subscription={subscription} onDone={onChanged} />
          ) : null}
        </div>
        {subscription.refundableUntil ? (
          <p className="text-sm text-text-muted">
            {t.refund.until(formatDate(subscription.refundableUntil))}
          </p>
        ) : null}
      </Card>

      {payment?.refundStatus === "FAILED" ? (
        <Alert kind="error" title={t.refund.failedTitle}>
          {t.refund.failedBody}
        </Alert>
      ) : null}
      {subscription.status === "REFUNDED" ? (
        <Alert kind="info" title={t.refund.refundedTitle}>
          {t.refund.refundedBody}
        </Alert>
      ) : null}
      {subscription.status === "CHARGEBACK" ? (
        <Alert kind="warning" title={t.refund.chargebackTitle}>
          {t.refund.chargebackBody}
        </Alert>
      ) : null}

      {/* Mudanças de estado são anunciadas (role="status" do Alert). */}
      {subscription.status === "ACTIVE" && end ? (
        <Alert kind="success" title={t.activeTitle}>
          {pendingPayment ? t.renewalPixBody : t.activeBody(end)}{" "}
          <ButtonLink href={`/@${creator.handle}`} variant="ghost" size="sm">
            {t.seePosts(creator.handle)}
          </ButtonLink>
        </Alert>
      ) : null}

      {subscription.status === "PAST_DUE" && subscription.graceEndsAt ? (
        <Alert kind="warning" title={t.pastDueTitle}>
          {t.pastDueBody(formatDate(subscription.graceEndsAt))}
        </Alert>
      ) : null}

      {subscription.status === "CANCELED_AT_PERIOD_END" && end ? (
        <Alert kind="info" title={t.canceledTitle}>
          {t.canceledBody(end)}
        </Alert>
      ) : null}

      {subscription.status === "EXPIRED" && end ? (
        <Alert kind="info" title={t.expiredTitle}>
          {t.expiredBody(end)}{" "}
          <ButtonLink href={`/assinar/${plan.id}`} variant="ghost" size="sm">
            {t.subscribeAgain}
          </ButtonLink>
        </Alert>
      ) : null}

      {subscription.status === "EXPIRED" && !subscription.currentPeriodEnd ? (
        <Alert kind="error" title={t.failedTitle}>
          {payment?.failureReason ? `${payment.failureReason} ` : null}
          {t.failedBody}{" "}
          <ButtonLink href={`/assinar/${plan.id}`} variant="ghost" size="sm">
            {t.tryAgain}
          </ButtonLink>
        </Alert>
      ) : null}

      {pendingPayment?.method === "PIX" && pendingPayment.pixCopyPaste ? (
        <PixPanel code={pendingPayment.pixCopyPaste} expiresAt={pendingPayment.expiresAt} />
      ) : null}
      {pendingPayment?.method === "CARD" ? <Alert kind="info">{t.cardPending}</Alert> : null}

      {pendingPayment && subscription.sandbox ? (
        <SandboxSimulator
          paymentId={pendingPayment.id}
          method={pendingPayment.method}
          onSent={onChanged}
        />
      ) : null}

      {subscription.sandbox &&
      payment?.method === "CARD" &&
      payment.status === "CONFIRMED" &&
      (subscription.status === "ACTIVE" || subscription.status === "CANCELED_AT_PERIOD_END") ? (
        <SandboxChargeback paymentId={payment.id} onSent={onChanged} />
      ) : null}
    </div>
  );
}

/** Reembolso da primeira cobrança (D51): botão e confirmação, com a consequência escrita. */
function RefundRequest({
  subscription,
  onDone,
}: {
  subscription: SubscriptionDetail;
  onDone: () => void;
}) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try {
      const next = await api<SubscriptionDetail>(
        `/me/subscriptions/${encodeURIComponent(subscription.id)}/refund`,
        { method: "POST" },
      );
      const outcome = next.payment?.refundStatus;
      toast.show(
        outcome === "SUCCEEDED"
          ? { tone: "success", title: t.refund.done }
          : outcome === "FAILED"
            ? { tone: "error", title: t.refund.failedTitle }
            : { tone: "info", title: t.refund.pending },
      );
      setConfirming(false);
      onDone();
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
        {t.refund.action}
      </Button>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => void send()}
        title={t.refund.title}
        consequence={t.refund.body(formatBRL(subscription.amountCents))}
        confirmLabel={t.refund.confirm}
        cancelLabel={t.refund.keep}
        busy={busy}
      />
    </>
  );
}

/** Só no ambiente de teste: o titular do cartão contesta o pagamento no banco. */
function SandboxChargeback({ paymentId, onSent }: { paymentId: string; onSent: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function simulate() {
    setBusy(true);
    try {
      await api(`/sandbox/payments/${paymentId}/simulate`, { body: { scenario: "chargeback" } });
      toast.show({ tone: "info", title: t.simulator.sent });
      onSent();
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card padding="lg" className="flex flex-col gap-3 border-dashed">
      <h2 className="font-display text-title-sm font-bold">{t.simulator.title}</h2>
      <p className="text-sm text-text-muted">{t.simulator.chargebackBody}</p>
      <div>
        <Button variant="ghost" size="sm" loading={busy} onClick={simulate}>
          {t.simulator.chargeback}
        </Button>
      </div>
    </Card>
  );
}

function PixPanel({ code, expiresAt }: { code: string; expiresAt: string | null }) {
  const toast = useToast();
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      toast.show({ tone: "success", title: t.copied });
    } catch {
      // Sem permissão de área de transferência: o código continua visível para copiar à mão.
      toast.show({ tone: "error", title: t.copyFailed });
    }
  }
  return (
    <Card padding="lg" className="flex flex-col gap-4">
      <h2 className="font-display text-title-sm font-bold">{t.pixTitle}</h2>
      <p>{t.pixInstructions}</p>
      <FormField id="pix-code" label={t.pixCode}>
        {(controlProps) => (
          <Textarea
            {...controlProps}
            readOnly
            rows={3}
            value={code}
            className="font-mono text-sm"
            onFocus={(event) => event.currentTarget.select()}
          />
        )}
      </FormField>
      <div>
        <Button variant="secondary" onClick={copy}>
          {t.copy}
        </Button>
      </div>
      <p className="text-sm text-text-muted">
        {expiresAt ? `${t.pixExpires(formatDateTime(expiresAt))} ` : null}
        {t.waiting}
      </p>
    </Card>
  );
}

/** Só no ambiente de teste: faz o papel do provedor (a API recusa fora do sandbox). */
function SandboxSimulator({
  paymentId,
  method,
  onSent,
}: {
  paymentId: string;
  method: "PIX" | "CARD";
  onSent: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<SandboxScenarioValue | null>(null);
  async function simulate(scenario: SandboxScenarioValue) {
    setBusy(scenario);
    try {
      await api(`/sandbox/payments/${paymentId}/simulate`, { body: { scenario } });
      toast.show({ tone: "info", title: t.simulator.sent });
      onSent();
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }
  return (
    <Card padding="lg" className="flex flex-col gap-3 border-dashed">
      <h2 className="font-display text-title-sm font-bold">{t.simulator.title}</h2>
      <p className="text-sm text-text-muted">{t.simulator.body}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          loading={busy === "pay"}
          disabled={busy !== null}
          onClick={() => simulate("pay")}
        >
          {t.simulator.pay}
        </Button>
        {method === "PIX" ? (
          <Button
            variant="ghost"
            size="sm"
            loading={busy === "expire"}
            disabled={busy !== null}
            onClick={() => simulate("expire")}
          >
            {t.simulator.expire}
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            loading={busy === "fail"}
            disabled={busy !== null}
            onClick={() => simulate("fail")}
          >
            {t.simulator.fail}
          </Button>
        )}
      </div>
    </Card>
  );
}
