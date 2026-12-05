"use client";

import type { ReactNode } from "react";
import { SUBSCRIBER_NAV } from "@/components/layout/nav";
import { PanelShell } from "@/components/layout/panel-shell";

/**
 * Área logada do usuário (painel do assinante, PRODUCT_SPEC §4.3). Os painéis do
 * criador e da administração usam a mesma moldura e entram nas fases em que existirem.
 */
export default function PanelLayout({ children }: { children: ReactNode }) {
  return (
    <PanelShell area="subscriber" nav={SUBSCRIBER_NAV}>
      {children}
    </PanelShell>
  );
}
