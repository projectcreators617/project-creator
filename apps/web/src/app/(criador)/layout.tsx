import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CREATOR_NAV } from "@/components/layout/nav";
import { PanelShell } from "@/components/layout/panel-shell";
import { NO_INDEX } from "@/lib/seo";

/** Área logada: nunca entra em buscadores (§8). */
export const metadata: Metadata = { robots: NO_INDEX };

/** Painel do criador (PRODUCT_SPEC §4.2). Quem é criador é decidido pela API (403). */
export default function CreatorLayout({ children }: { children: ReactNode }) {
  return (
    <PanelShell area="creator" nav={CREATOR_NAV}>
      {children}
    </PanelShell>
  );
}
