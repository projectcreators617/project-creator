import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ADMIN_NAV } from "@/components/layout/nav";
import { PanelShell } from "@/components/layout/panel-shell";
import { NO_INDEX } from "@/lib/seo";

/** Área logada: nunca entra em buscadores (§8). */
export const metadata: Metadata = { robots: NO_INDEX };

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
