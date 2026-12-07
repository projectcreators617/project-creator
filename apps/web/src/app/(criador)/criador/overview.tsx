"use client";

import { CreatorMetricsPanel } from "./creator-metrics";
import { useSyncExternalStore } from "react";
import type { OwnCreatorProfile, OwnPlansResponse, OwnPost } from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import { Alert, Card, LoadingRegion, Skeleton } from "@/components/ds/display";
import { Stepper, type Step } from "@/components/ds/data";
import { useToast } from "@/components/ds/toast";
import { CreatorOnly } from "@/components/creator-only";
import { api } from "@/lib/api";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.creatorPanel.overview;

/** Perfil completo: foto, bio e ao menos uma categoria (o que a busca e a página usam). */
export function isProfileComplete(profile: OwnCreatorProfile): boolean {
  return Boolean(profile.avatar && profile.bio && profile.categorySlugs.length > 0);
}

/**
 * Etapas do onboarding (§4.2). Entram só as que já têm tela; os dados de recebimento
 * entram com os repasses.
 */
export function onboardingSteps(
  profile: OwnCreatorProfile,
  progress: { hasPlan: boolean; hasPublished: boolean },
): Step[] {
  const done = {
    profile: isProfileComplete(profile),
    identity: profile.kycApproved,
    firstPlan: progress.hasPlan,
    firstPost: progress.hasPublished,
  };
  const order = ["profile", "identity", "firstPlan", "firstPost"] as const;
  // A etapa atual é a primeira que falta; as seguintes ficam "a fazer".
  const current = order.find((id) => !done[id]);
  return order.map((id) => ({
    id,
    label: t.steps[id],
    status: done[id] ? "done" : id === current ? "current" : "todo",
  }));
}

const loadProgress = async () => {
  const [published, plans] = await Promise.all([
    api<{ posts: OwnPost[] }>("/me/posts?status=PUBLISHED"),
    api<OwnPlansResponse>("/me/plans"),
  ]);
  return { hasPublished: published.posts.length > 0, hasPlan: plans.plans.length > 0 };
};

const noSubscribe = () => () => {};

export function CreatorOverview() {
  return (
    <CreatorOnly>
      {(profile) => (
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-title-md font-bold">{t.title}</h1>
            <p className="text-text-muted">{t.hello(profile.publicName)}</p>
          </div>
          {profile.status === "ONBOARDING" ? <Alert kind="info">{t.onboarding}</Alert> : null}
          {profile.kycApproved ? <CreatorMetricsPanel /> : null}
          <Card padding="lg" className="flex flex-col gap-4">
            <h2 className="font-display text-title-sm font-bold">{t.checklistTitle}</h2>
            <Checklist profile={profile} />
          </Card>
          <ProfileLink handle={profile.handle} />
        </div>
      )}
    </CreatorOnly>
  );
}

function Checklist({ profile }: { profile: OwnCreatorProfile }) {
  const { data } = useLoader(loadProgress);
  if (!data) {
    return (
      <LoadingRegion>
        <Skeleton className="h-24 w-full" />
      </LoadingRegion>
    );
  }
  return (
    <>
      <Stepper label={t.checklistLabel} steps={onboardingSteps(profile, data)} />
      <div className="flex flex-wrap gap-3">
        <ButtonLink href="/criador/perfil" variant="secondary">
          {t.editProfile}
        </ButtonLink>
        {profile.kycApproved ? null : (
          <ButtonLink href="/criador/verificacao" variant="secondary">
            {t.verifyIdentity}
          </ButtonLink>
        )}
        <ButtonLink href="/criador/planos/novo" variant="secondary">
          {t.newPlan}
        </ButtonLink>
        <ButtonLink href="/criador/posts/novo" variant="secondary">
          {t.newPost}
        </ButtonLink>
      </div>
    </>
  );
}

function ProfileLink({ handle }: { handle: string }) {
  const toast = useToast();
  // Endereço absoluto só existe no navegador; no servidor, mostra o caminho.
  const origin = useSyncExternalStore(
    noSubscribe,
    () => window.location.origin,
    () => "",
  );
  const url = `${origin}/@${handle}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.show({ tone: "success", title: t.copied });
    } catch {
      // Navegador sem permissão de área de transferência: a pessoa copia o texto exibido.
      toast.show({ tone: "error", title: t.copyFailed });
    }
  }

  return (
    <Card padding="lg" className="flex flex-col gap-3">
      <h2 className="font-display text-title-sm font-bold">{t.linkTitle}</h2>
      <p className="text-text-muted">{t.linkHint}</p>
      <p className="rounded-md border border-border bg-surface-muted px-3 py-2 font-medium break-all">
        {url}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => void copy()}>{t.copy}</Button>
        <ButtonLink href={`/@${handle}`} variant="secondary">
          {t.viewProfile}
        </ButtonLink>
      </div>
    </Card>
  );
}
