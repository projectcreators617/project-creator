/**
 * Itens de menu de cada painel. Só entram destinos que já existem: cada fase acrescenta
 * os seus (ex.: Fase 2 traz posts e planos para o criador).
 */
import { IconShield } from "@/components/ds/icons";
import { MESSAGES } from "@/messages/pt-BR";
import type { NavItem } from "./panel-shell";

export const SUBSCRIBER_NAV: readonly NavItem[] = [
  { href: "/conta", label: MESSAGES.layout.subscriberNav.account, icon: <IconShield /> },
];
