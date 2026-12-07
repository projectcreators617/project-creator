/**
 * Itens de menu de cada painel. Só entram destinos que já existem: cada fase acrescenta
 * os seus (ex.: Fase 2 traz posts e planos para o criador).
 */
import {
  IconLock,
  IconBell,
  IconFlag,
  IconPercent,
  IconHeart,
  IconHome,
  IconInbox,
  IconSearch,
  IconShield,
  IconTag,
  IconWallet,
  IconUpload,
  IconUser,
} from "@/components/ds/icons";
import { MESSAGES } from "@/messages/pt-BR";
import type { NavItem } from "./panel-shell";

export const SUBSCRIBER_NAV: readonly NavItem[] = [
  { href: "/conta", label: MESSAGES.layout.subscriberNav.account, icon: <IconShield /> },
  { href: "/conta/favoritos", label: MESSAGES.layout.subscriberNav.favorites, icon: <IconHeart /> },
  {
    href: "/conta/notificacoes",
    label: MESSAGES.layout.subscriberNav.notifications,
    icon: <IconBell />,
  },
  {
    href: "/conta/assinaturas",
    label: MESSAGES.layout.subscriberNav.subscriptions,
    icon: <IconTag />,
  },
  { href: "/conta/denuncias", label: MESSAGES.layout.subscriberNav.reports, icon: <IconFlag /> },
  { href: "/conta/privacidade", label: MESSAGES.layout.subscriberNav.privacy, icon: <IconLock /> },
  {
    href: "/conta/criador",
    label: MESSAGES.layout.subscriberNav.becomeCreator,
    icon: <IconUser />,
  },
];

/** Painel do criador (§4.2). */
export const CREATOR_NAV: readonly NavItem[] = [
  { href: "/criador", label: MESSAGES.layout.creatorNav.overview, icon: <IconHome /> },
  { href: "/criador/posts", label: MESSAGES.layout.creatorNav.posts, icon: <IconUpload /> },
  { href: "/criador/planos", label: MESSAGES.layout.creatorNav.plans, icon: <IconTag /> },
  { href: "/criador/financeiro", label: MESSAGES.layout.creatorNav.finance, icon: <IconWallet /> },
  { href: "/criador/perfil", label: MESSAGES.layout.creatorNav.profile, icon: <IconUser /> },
  { href: "/criador/verificacao", label: MESSAGES.layout.creatorNav.kyc, icon: <IconShield /> },
  {
    href: "/criador/pessoas",
    label: MESSAGES.layout.creatorNav.participants,
    icon: <IconUser />,
  },
  { href: "/criador/moderacao", label: MESSAGES.layout.creatorNav.moderation, icon: <IconFlag /> },
];

/** Painel administrativo (§4.4). A API exige papel administrativo e 2FA em cada rota. */
export const ADMIN_NAV: readonly NavItem[] = [
  { href: "/admin", label: MESSAGES.layout.adminNav.overview, icon: <IconHome /> },
  { href: "/admin/usuarios", label: MESSAGES.layout.adminNav.users, icon: <IconUser /> },
  {
    href: "/admin/candidaturas",
    label: MESSAGES.layout.adminNav.applications,
    icon: <IconInbox />,
  },
  { href: "/admin/convites", label: MESSAGES.layout.adminNav.invites, icon: <IconUser /> },
  { href: "/admin/denuncias", label: MESSAGES.layout.adminNav.reports, icon: <IconFlag /> },
  { href: "/admin/contestacoes", label: MESSAGES.layout.adminNav.appeals, icon: <IconInbox /> },
  { href: "/admin/comissao", label: MESSAGES.layout.adminNav.commission, icon: <IconPercent /> },
  { href: "/admin/financeiro", label: MESSAGES.layout.adminNav.finance, icon: <IconTag /> },
  {
    href: "/admin/assinaturas",
    label: MESSAGES.layout.adminNav.subscriptions,
    icon: <IconHeart />,
  },
  { href: "/admin/jobs", label: MESSAGES.layout.adminNav.jobs, icon: <IconBell /> },
  { href: "/admin/auditoria", label: MESSAGES.layout.adminNav.audit, icon: <IconSearch /> },
  { href: "/admin/equipe", label: MESSAGES.layout.adminNav.staff, icon: <IconShield /> },
  { href: "/admin/acesso", label: MESSAGES.layout.adminNav.access, icon: <IconLock /> },
];
