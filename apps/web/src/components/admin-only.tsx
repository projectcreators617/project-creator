"use client";

import type { ReactNode } from "react";
import type { AdminPermission } from "@pc/contracts";
import { Alert } from "@/components/ds/display";
import { SignedIn } from "@/components/signed-in";
import { TextLink } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { MESSAGES } from "@/messages/pt-BR";

const ADMIN_ROLES = new Set(["ADMIN", "SUPER_ADMIN"]);

/**
 * Evita mostrar telas administrativas a quem não pode usá-las. A API recusa de qualquer
 * jeito (403) sem papel administrativo ou sem 2FA.
 */
export function AdminOnly({ children }: { children: ReactNode }) {
  return (
    <SignedIn>
      {(user) => {
        if (!ADMIN_ROLES.has(user.role)) {
          return <Alert kind="error">{MESSAGES.admin.noAccess}</Alert>;
        }
        if (!user.twoFactorEnabled) {
          return (
            <Alert kind="warning">
              {MESSAGES.admin.twoFactorFirst}{" "}
              <TextLink href="/conta">{MESSAGES.becomeCreator.goToAccount}</TextLink>
            </Alert>
          );
        }
        return children;
      }}
    </SignedIn>
  );
}

/**
 * A conta pode tomar essa decisão no painel (§4.4, ADR 0028)? Só para mostrar ou esconder
 * botões: a API confere a permissão de qualquer jeito.
 */
export function useAdminPermission(permission: AdminPermission): boolean {
  const { state } = useAuth();
  return state.status === "authenticated" && state.user.adminPermissions.includes(permission);
}
