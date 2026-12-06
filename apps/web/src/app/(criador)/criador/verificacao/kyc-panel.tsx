"use client";

/**
 * Verificação de identidade do criador (§15.1). Neste ambiente o provedor é simulado
 * (D66): o resultado é escolhido pelo próprio criador no cartão de teste, e a API aplica
 * do mesmo jeito que aplicará o resultado do provedor real.
 */
import { useState } from "react";
import type { KycStatusResponse, OwnCreatorProfile } from "@pc/contracts";
import { Button } from "@/components/ds/button";
import { Alert, Badge, Card, ErrorState, LoadingRegion, Skeleton } from "@/components/ds/display";
import { useToast } from "@/components/ds/toast";
import { CreatorOnly } from "@/components/creator-only";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.creatorPanel.kyc;

type SetProfile = (next: OwnCreatorProfile) => void;
type Decision = "APPROVED" | "REJECTED";

const loadStatus = () => api<KycStatusResponse>("/me/creator/kyc");

const STATE_BADGE = {
  NONE: "neutral",
  PENDING: "warning",
  APPROVED: "success",
  REJECTED: "error",
} as const;

export function KycPanel() {
  return (
    <CreatorOnly>
      {(_profile, setProfile) => (
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-title-md font-bold">{t.title}</h1>
            <p className="text-text-muted">{t.lead}</p>
          </div>
          <KycStatus setProfile={setProfile} />
        </div>
      )}
    </CreatorOnly>
  );
}

function KycStatus({ setProfile }: { setProfile: SetProfile }) {
  const toast = useToast();
  const { data, failed, reload } = useLoader(loadStatus);
  const [status, setStatus] = useState<KycStatusResponse | null>(null);
  const [busy, setBusy] = useState<"start" | Decision | null>(null);
  const current = status ?? data;

  if (failed && !current) {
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
  if (!current) {
    return (
      <LoadingRegion>
        <Skeleton className="h-40 w-full rounded-lg" />
      </LoadingRegion>
    );
  }

  async function start() {
    setBusy("start");
    try {
      const next = await api<KycStatusResponse>("/me/creator/kyc", { method: "POST" });
      // Provedor real: a coleta de documentos acontece na página dele.
      if (next.nextUrl) {
        window.location.assign(next.nextUrl);
        return;
      }
      setStatus(next);
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }

  async function simulate(decision: Decision) {
    setBusy(decision);
    try {
      const next = await api<KycStatusResponse>("/me/creator/kyc/sandbox-decision", {
        body: { decision },
      });
      setStatus(next);
      // Aprovação muda o perfil (verificado e ativo): o painel passa a refletir isso.
      setProfile(await api<OwnCreatorProfile>("/me/creator/profile"));
      toast.show({
        tone: decision === "APPROVED" ? "success" : "info",
        title: decision === "APPROVED" ? t.approvedToast : t.rejectedToast,
      });
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <Card padding="lg" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-title-sm font-bold">{t.statusTitle}</h2>
          <Badge tone={STATE_BADGE[current.state]}>{t.states[current.state]}</Badge>
        </div>
        <p>{t.descriptions[current.state]}</p>
        {current.state === "REJECTED" && current.rejectionReason ? (
          <Alert kind="warning" title={t.reasonTitle}>
            {current.rejectionReason}
          </Alert>
        ) : null}
        {current.startedAt ? (
          <p className="text-text-muted">
            {t.startedAt(formatDateTime(current.startedAt))}
            {current.decidedAt ? ` ${t.decidedAt(formatDateTime(current.decidedAt))}` : null}
          </p>
        ) : null}
        {current.state === "NONE" || current.state === "REJECTED" ? (
          <div>
            <Button loading={busy === "start"} onClick={() => void start()}>
              {current.state === "NONE" ? t.start : t.retry}
            </Button>
          </div>
        ) : null}
      </Card>

      {current.sandbox && current.state === "PENDING" ? (
        <Card padding="lg" className="flex flex-col gap-4 border-dashed">
          <h2 className="font-display text-title-sm font-bold">{t.sandbox.title}</h2>
          <Alert kind="warning">{t.sandbox.notice}</Alert>
          <div className="flex flex-wrap gap-3">
            <Button
              loading={busy === "APPROVED"}
              disabled={busy !== null && busy !== "APPROVED"}
              onClick={() => void simulate("APPROVED")}
            >
              {t.sandbox.approve}
            </Button>
            <Button
              variant="secondary"
              loading={busy === "REJECTED"}
              disabled={busy !== null && busy !== "REJECTED"}
              onClick={() => void simulate("REJECTED")}
            >
              {t.sandbox.reject}
            </Button>
          </div>
        </Card>
      ) : null}
    </>
  );
}
