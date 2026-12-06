"use client";

/**
 * Barra superior da área pública. Mostra só destinos que existem: explorar, entrar e
 * criar conta para visitantes, "Minha conta" para quem está logado.
 */
import Link from "next/link";
import { BRAND } from "@pc/contracts";
import { ButtonLink } from "@/components/ds/button";
import { Skeleton } from "@/components/ds/display";
import { NotificationBell } from "@/components/engagement/notification-bell";
import { useAuth } from "@/lib/auth-context";
import { MESSAGES } from "@/messages/pt-BR";

export function Navbar() {
  const { state } = useAuth();
  return (
    <header className="sticky top-0 z-(--z-sticky) border-b border-border bg-surface/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4">
        <Link href="/" className="font-display text-base font-extrabold tracking-tight text-text">
          {BRAND.name}
        </Link>
        <nav aria-label={MESSAGES.layout.accountNav} className="flex items-center gap-2">
          <ButtonLink href="/explorar" variant="ghost" size="sm">
            {MESSAGES.nav.explore}
          </ButtonLink>
          {state.status === "authenticated" ? (
            <>
              <NotificationBell />
              <ButtonLink href="/conta" variant="secondary" size="sm">
                {MESSAGES.nav.account}
              </ButtonLink>
            </>
          ) : state.status === "anonymous" ? (
            <>
              <ButtonLink href="/entrar" variant="ghost" size="sm">
                {MESSAGES.nav.login}
              </ButtonLink>
              <ButtonLink href="/criar-conta" size="sm">
                {MESSAGES.nav.register}
              </ButtonLink>
            </>
          ) : (
            <Skeleton className="h-9 w-40" />
          )}
        </nav>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-text-muted sm:flex-row sm:items-center sm:justify-between">
        <p>
          {BRAND.name} · {MESSAGES.home.adultsOnly}
        </p>
        <nav aria-label={MESSAGES.layout.legalNav} className="flex flex-wrap gap-4">
          <Link href="/termos" className="underline underline-offset-2 hover:text-text">
            {MESSAGES.nav.terms}
          </Link>
          <Link href="/privacidade" className="underline underline-offset-2 hover:text-text">
            {MESSAGES.nav.privacy}
          </Link>
          <Link
            href="/politica-de-conteudo"
            className="underline underline-offset-2 hover:text-text"
          >
            {MESSAGES.nav.contentPolicy}
          </Link>
        </nav>
      </div>
    </footer>
  );
}
