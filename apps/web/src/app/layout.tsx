import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { BRAND } from "@pc/contracts";
import { SiteHeader } from "@/components/site-header";
import { TextLink } from "@/components/ui";
import { AuthProvider } from "@/lib/auth-context";
import { serverConfig } from "@/lib/server-config";
import { MESSAGES } from "@/messages/pt-BR";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: BRAND.name, template: `%s · ${BRAND.name}` },
  // Fase 1A: nada para indexar ainda.
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Renderização dinâmica: o nonce da CSP (src/proxy.ts) é novo a cada requisição.
  await connection();
  const { PAYMENTS_MODE } = serverConfig();

  return (
    <html lang="pt-BR">
      <body className="flex min-h-screen flex-col bg-white text-neutral-900">
        <a
          href="#conteudo"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:rounded-md focus:bg-white focus:px-3 focus:py-2"
        >
          {MESSAGES.common.skipToContent}
        </a>
        {PAYMENTS_MODE === "sandbox" ? (
          <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-950">
            {MESSAGES.common.sandboxBanner}
          </div>
        ) : null}
        <AuthProvider>
          <SiteHeader />
          <main id="conteudo" className="flex-1 px-4 py-10">
            {children}
          </main>
        </AuthProvider>
        <footer className="border-t border-neutral-200 px-4 py-6 text-sm text-neutral-600">
          <nav aria-label="Documentos" className="mx-auto flex max-w-4xl gap-4">
            <TextLink href="/termos">{MESSAGES.nav.terms}</TextLink>
            <TextLink href="/privacidade">{MESSAGES.nav.privacy}</TextLink>
          </nav>
        </footer>
      </body>
    </html>
  );
}
