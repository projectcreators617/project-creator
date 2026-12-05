"use client";

import type { ReactNode } from "react";
import { ADMIN_NAV } from "@/components/layout/nav";
import { PanelShell } from "@/components/layout/panel-shell";

/**
 * Painel administrativo (PRODUCT_SPEC §4.4): rota separada, sem links a partir da área
 * pública. Cada chamada à API exige papel administrativo e 2FA; esta moldura não decide nada.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <PanelShell area="admin" nav={ADMIN_NAV}>
      {children}
    </PanelShell>
  );
}
