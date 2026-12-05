"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { LoadingRegion, Skeleton } from "@/components/ds/display";
import { useAuth, type CurrentUser } from "@/lib/auth-context";
import { loginUrl } from "@/lib/navigation";

/**
 * Mostra o conteúdo só com sessão aberta; sem sessão, leva ao login e volta depois.
 * A proteção de verdade está na API (401/403): isto só evita uma tela vazia.
 */
export function SignedIn({ children }: { children: (user: CurrentUser) => ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { state } = useAuth();

  useEffect(() => {
    if (state.status === "anonymous") router.replace(loginUrl(pathname));
  }, [state.status, router, pathname]);

  if (state.status !== "authenticated") {
    return (
      <LoadingRegion className="flex max-w-3xl flex-col gap-6">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-48 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  return <>{children(state.user)}</>;
}
