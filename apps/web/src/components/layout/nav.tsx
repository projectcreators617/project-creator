/**
 * Itens de menu de cada painel. Só entram destinos que já existem: cada fase acrescenta
 * os seus (ex.: Fase 2 traz posts e planos para o criador).
 */
import { IconInbox, IconShield, IconUser } from "@/components/ds/icons";
import { MESSAGES } from "@/messages/pt-BR";
import type { NavItem } from "./panel-shell";

export const SUBSCRIBER_NAV: readonly NavItem[] = [
  { href: "/conta", label: MESSAGES.layout.subscriberNav.account, icon: <IconShield /> },
  {
    href: "/conta/criador",
    label: MESSAGES.layout.subscriberNav.becomeCreator,
    icon: <IconUser />,
  },
];

/** Painel administrativo (§4.4). A API exige papel administrativo e 2FA em cada rota. */
export const ADMIN_NAV: readonly NavItem[] = [
  {
    href: "/admin/candidaturas",
    label: MESSAGES.layout.adminNav.applications,
    icon: <IconInbox />,
  },
  { href: "/admin/convites", label: MESSAGES.layout.adminNav.invites, icon: <IconUser /> },
];
