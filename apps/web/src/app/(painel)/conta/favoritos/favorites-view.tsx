"use client";

import { useSearchParams } from "next/navigation";
import { useCallback } from "react";
import type { FavoritesResponse } from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import { ErrorState, LoadingRegion, Skeleton } from "@/components/ds/display";
import { CreatorResults } from "@/components/discovery/creator-results";
import { SignedIn } from "@/components/signed-in";
import { api } from "@/lib/api";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.engagement.favorites;

export function FavoritesView() {
  return (
    <SignedIn>
      {() => (
        <div className="flex w-full flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-title-md font-bold">{t.title}</h1>
            <p className="text-text-muted">{t.lead}</p>
          </div>
          <FavoritesList />
        </div>
      )}
    </SignedIn>
  );
}

function FavoritesList() {
  const params = useSearchParams();
  const raw = Number.parseInt(params.get("pagina") ?? "1", 10);
  const page = Number.isInteger(raw) && raw >= 1 ? raw : 1;
  const load = useCallback(() => api<FavoritesResponse>(`/me/favorites?page=${page}`), [page]);
  const { data, failed, loading, reload } = useLoader(load);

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
  if (!data || loading) {
    return (
      <LoadingRegion>
        <Skeleton className="h-40 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  return (
    <CreatorResults
      creators={data.creators}
      page={page}
      hasMore={data.hasMore}
      hrefForPage={(next) => (next > 1 ? `/conta/favoritos?pagina=${next}` : "/conta/favoritos")}
      emptyTitle={t.empty}
      emptyDescription={
        <ButtonLink href="/explorar" variant="secondary">
          {MESSAGES.home.explore}
        </ButtonLink>
      }
    />
  );
}
