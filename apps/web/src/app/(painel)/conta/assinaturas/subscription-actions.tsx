"use client";

import { useState } from "react";
import type { SubscriptionDetail } from "@pc/contracts";
import { Button } from "@/components/ds/button";
import { ConfirmDialog } from "@/components/ds/dialog";
import { useToast } from "@/components/ds/toast";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.subscription;

/**
 * Cancelar (dois cliques: botão e confirmação, D50) e desfazer o cancelamento. Os botões só
 * aparecem quando a API diz que a ação vale agora; a API confere de novo ao receber.
 */
export function SubscriptionActions({
  subscription,
  onChanged,
}: {
  subscription: SubscriptionDetail;
  onChanged: (next: SubscriptionDetail) => void;
}) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function send(action: "cancel" | "reactivate") {
    setBusy(true);
    try {
      const next = await api<SubscriptionDetail>(
        `/me/subscriptions/${encodeURIComponent(subscription.id)}/${action}`,
        { method: "POST" },
      );
      toast.show({ tone: "success", title: action === "cancel" ? t.canceled : t.reactivated });
      setConfirming(false);
      onChanged(next);
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  if (!subscription.canCancel && !subscription.canReactivate) return null;
  const end = subscription.currentPeriodEnd ? formatDate(subscription.currentPeriodEnd) : "";
  return (
    <>
      {subscription.canCancel ? (
        <Button variant="ghost" size="sm" onClick={() => setConfirming(true)}>
          {t.cancel}
        </Button>
      ) : null}
      {subscription.canReactivate ? (
        <Button variant="secondary" size="sm" loading={busy} onClick={() => send("reactivate")}>
          {t.reactivate}
        </Button>
      ) : null}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => void send("cancel")}
        title={t.cancelTitle}
        consequence={t.cancelBody(end)}
        confirmLabel={t.cancelConfirm}
        cancelLabel={t.keep}
        busy={busy}
      />
    </>
  );
}
