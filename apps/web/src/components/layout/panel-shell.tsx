"use client";

/**
 * Moldura dos painéis logados (assinante, criador e admin): menu lateral no computador,
 * gaveta no celular. O menu recebe só destinos que existem; cada fase acrescenta os seus.
 * Quem pode ver cada painel é decidido pela API, nunca por este componente.
 */
import Link from "next/link";
import { NotificationBell } from "@/components/engagement/notification-bell";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { BRAND } from "@pc/contracts";
import { IconButton } from "@/components/ds/button";
import { cx } from "@/components/ds/cx";
import { Drawer } from "@/components/ds/dialog";
import { IconMenu } from "@/components/ds/icons";
import { MESSAGES } from "@/messages/pt-BR";

export type PanelArea = "subscriber" | "creator" | "admin";

export interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
}

const AREA_STYLE: Record<PanelArea, string> = {
  subscriber: "bg-surface",
  creator: "bg-surface",
  // O admin tem uma faixa própria, para nunca ser confundido com a área do usuário.
  admin: "bg-text text-surface",
};

/**
 * Item atual do menu: o endereço exato ou, se não houver, o item mais específico que
 * contém a página (ex.: "/conta/criador" marca "Tornar-se criador", não "Conta").
 */
export function activeHref(items: readonly NavItem[], currentPath: string): string | null {
  if (items.some((item) => item.href === currentPath)) return currentPath;
  let best: string | null = null;
  for (const item of items) {
    if (currentPath.startsWith(`${item.href}/`) && item.href.length > (best?.length ?? 0)) {
      best = item.href;
    }
  }
  return best;
}

export function Sidebar({
  label,
  items,
  currentPath,
  onNavigate,
}: {
  label: string;
  items: readonly NavItem[];
  currentPath: string;
  onNavigate?: () => void;
}) {
  const active = activeHref(items, currentPath);
  return (
    <nav aria-label={label}>
      <ul className="flex flex-col gap-1">
        {items.map((item) => {
          const current = item.href === active;
          return (
            <li key={item.label}>
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                {...(onNavigate ? { onClick: onNavigate } : {})}
                className={cx(
                  "flex min-h-11 items-center gap-3 rounded-md px-3 text-[0.9375rem] font-medium",
                  current
                    ? "bg-brand-soft text-text"
                    : "text-text-muted hover:bg-surface-muted hover:text-text",
                )}
              >
                <span className={current ? "text-brand" : undefined}>{item.icon}</span>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function PanelShell({
  area,
  nav,
  children,
  currentPath: currentPathOverride,
  contentAs: Content = "main",
}: {
  area: PanelArea;
  nav: readonly NavItem[];
  children: ReactNode;
  /** Só para pré-visualizações (catálogo); nas rotas reais vem da URL. */
  currentPath?: string;
  /** "div" só em pré-visualizações, que já estão dentro do <main> da página. */
  contentAs?: "main" | "div";
}) {
  const pathname = usePathname();
  const currentPath = currentPathOverride ?? pathname;
  const [menuOpen, setMenuOpen] = useState(false);
  const t = MESSAGES.layout.areas[area];

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <div
        className={cx(
          "flex h-14 items-center justify-between gap-3 border-b border-border px-4",
          AREA_STYLE[area],
        )}
      >
        <div className="flex items-center gap-2">
          <IconButton
            label={MESSAGES.ds.openMenu}
            icon={<IconMenu />}
            onClick={() => setMenuOpen(true)}
            className={cx("lg:hidden", area === "admin" && "text-surface hover:bg-transparent")}
          />
          <p className="flex items-center gap-2 font-display text-base font-bold">
            {area === "admin" ? (
              <span>{BRAND.name}</span>
            ) : (
              <Link href="/" className="font-extrabold tracking-tight">
                {BRAND.name}
              </Link>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-semibold">{t.title}</span>
          </p>
        </div>
        {/* Pré-visualizações do catálogo não têm sessão: sem sino. */}
        {currentPathOverride === undefined ? (
          <NotificationBell className={area === "admin" ? "hover:bg-transparent" : ""} />
        ) : null}
      </div>
      <div className="mx-auto flex w-full max-w-6xl flex-1 gap-8 px-4 py-8">
        <aside className="hidden w-60 shrink-0 lg:block">
          <Sidebar label={t.navLabel} items={nav} currentPath={currentPath} />
        </aside>
        <Content id={Content === "main" ? "conteudo" : undefined} className="min-w-0 flex-1">
          {children}
        </Content>
      </div>
      <Drawer open={menuOpen} onClose={() => setMenuOpen(false)} title={t.title}>
        <Sidebar
          label={t.navLabel}
          items={nav}
          currentPath={currentPath}
          onNavigate={() => setMenuOpen(false)}
        />
      </Drawer>
    </div>
  );
}
