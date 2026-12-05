"use client";

import type { ReactNode } from "react";
import { CREATOR_NAV } from "@/components/layout/nav";
import { PanelShell } from "@/components/layout/panel-shell";

/** Painel do criador (PRODUCT_SPEC §4.2). Quem é criador é decidido pela API (403). */
export default function CreatorLayout({ children }: { children: ReactNode }) {
  return (
    <PanelShell area="creator" nav={CREATOR_NAV}>
      {children}
    </PanelShell>
  );
}
