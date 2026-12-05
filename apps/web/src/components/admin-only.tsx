"use client";

import type { ReactNode } from "react";
import { Alert } from "@/components/ds/display";
import { SignedIn } from "@/components/signed-in";
import { TextLink } from "@/components/ui";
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
