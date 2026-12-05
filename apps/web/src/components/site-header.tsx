"use client";

import Link from "next/link";
import { BRAND } from "@pc/contracts";
import { useAuth } from "@/lib/auth-context";
import { MESSAGES } from "@/messages/pt-BR";

export function SiteHeader() {
  const { state } = useAuth();
  return (
    <header className="border-b border-neutral-200 px-4 py-4">
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-4">
        <Link href="/" className="font-semibold tracking-wide">
          {BRAND.name}
        </Link>
        <nav aria-label="Conta" className="flex gap-4 text-sm">
          {state.status === "authenticated" ? (
            <Link href="/conta" className="underline underline-offset-2">
              {MESSAGES.nav.account}
            </Link>
          ) : state.status === "anonymous" ? (
            <>
              <Link href="/entrar" className="underline underline-offset-2">
                {MESSAGES.nav.login}
              </Link>
              <Link href="/criar-conta" className="underline underline-offset-2">
                {MESSAGES.nav.register}
              </Link>
            </>
          ) : null}
        </nav>
      </div>
    </header>
  );
}
