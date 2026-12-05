"use client";

import { useState, type ReactNode } from "react";
import type { OwnCreatorProfile } from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import { Alert, Card, ErrorState, LoadingRegion, Skeleton } from "@/components/ds/display";
import { SignedIn } from "@/components/signed-in";
import { api, ApiError } from "@/lib/api";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.creatorPanel;

type Loaded = { kind: "profile"; profile: OwnCreatorProfile } | { kind: "not-creator" };

async function loadProfile(): Promise<Loaded> {
  try {
    return { kind: "profile", profile: await api<OwnCreatorProfile>("/me/creator/profile") };
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return { kind: "not-creator" };
    throw error;
  }
}

/**
 * Carrega o perfil do criador logado e entrega às telas do painel. Quem não é criador vê
 * o caminho para se candidatar. A API recusa as ações de qualquer jeito (403).
 */
export function CreatorOnly({
  children,
}: {
  children: (
    profile: OwnCreatorProfile,
    setProfile: (next: OwnCreatorProfile) => void,
  ) => ReactNode;
}) {
  return <SignedIn>{() => <CreatorProfileLoader>{children}</CreatorProfileLoader>}</SignedIn>;
}

function CreatorProfileLoader({
  children,
}: {
  children: (
    profile: OwnCreatorProfile,
    setProfile: (next: OwnCreatorProfile) => void,
  ) => ReactNode;
}) {
  // Função de módulo: identidade estável, carrega uma vez ao montar.
  const { data, failed, reload } = useLoader(loadProfile);
  // Perfil devolvido pela última alteração (a API responde com o perfil atualizado).
  const [updated, setUpdated] = useState<OwnCreatorProfile | null>(null);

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
      <LoadingRegion className="flex max-w-3xl flex-col gap-6">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-48 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  if (data.kind === "not-creator") {
    return (
      <Card padding="lg" className="flex max-w-3xl flex-col items-start gap-4">
        <p>{t.notCreator}</p>
        <ButtonLink href="/conta/criador">{t.goApply}</ButtonLink>
      </Card>
    );
  }
  const profile = updated ?? data.profile;
  if (profile.status === "SUSPENDED" || profile.status === "CLOSED") {
    return <Alert kind="error">{t.unavailable}</Alert>;
  }
  return <>{children(profile, setUpdated)}</>;
}
