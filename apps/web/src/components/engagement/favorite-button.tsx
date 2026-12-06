"use client";

/**
 * Favoritar um criador (§4.3). Visitante vai para o login e volta à página; quem está
 * logado alterna na hora, com o estado anunciado por aria-pressed.
 */
import { useCallback, useState } from "react";
import type { FavoriteStatus } from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import { IconHeart } from "@/components/ds/icons";
import { useToast } from "@/components/ds/toast";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { loginUrl } from "@/lib/navigation";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.engagement.favorites;

export function FavoriteButton({ handle }: { handle: string }) {
  const { state } = useAuth();
  if (state.status === "anonymous") {
    return (
      <ButtonLink href={loginUrl(`/@${handle}`)} variant="secondary" size="sm">
        <IconHeart size={18} />
        {t.add}
      </ButtonLink>
    );
  }
  if (state.status !== "authenticated") return null;
  return <FavoriteToggle handle={handle} />;
}

function FavoriteToggle({ handle }: { handle: string }) {
  const toast = useToast();
  const load = useCallback(
    () => api<FavoriteStatus>(`/me/favorites/${encodeURIComponent(handle)}`),
    [handle],
  );
  const { data } = useLoader(load);
  const [override, setOverride] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const favorited = override ?? data?.favorited ?? false;

  async function toggle() {
    setBusy(true);
    try {
      const next = await api<FavoriteStatus>(`/me/favorites/${encodeURIComponent(handle)}`, {
        method: favorited ? "DELETE" : "PUT",
      });
      setOverride(next.favorited);
      toast.show({ tone: "success", title: next.favorited ? t.added : t.removed });
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      variant="secondary"
      size="sm"
      aria-pressed={favorited}
      loading={busy}
      disabled={!data}
      onClick={() => void toggle()}
    >
      <IconHeart size={18} fill={favorited ? "currentColor" : "none"} />
      {favorited ? t.saved : t.add}
    </Button>
  );
}
