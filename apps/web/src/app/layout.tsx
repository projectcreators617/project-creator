import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { BRAND } from "@pc/contracts";
import { ToastProvider } from "@/components/ds/toast";
import { AuthProvider } from "@/lib/auth-context";
import { serverConfig } from "@/lib/server-config";
import { publicRobots } from "@/lib/seo";
import { MESSAGES } from "@/messages/pt-BR";
import "./globals.css";

export function generateMetadata(): Metadata {
  return {
    title: { default: BRAND.name, template: `%s · ${BRAND.name}` },
    description: MESSAGES.home.lead,
    metadataBase: new URL(serverConfig().APP_WEB_URL),
    // Páginas públicas: indexáveis só em produção. Painéis e tokens se excluem (lib/seo).
    robots: publicRobots(),
  };
}

/**
 * Raiz comum a todas as áreas. A moldura de cada uma (pública ou painel) fica nos
 * layouts dos grupos (public) e (painel), que também definem o <main id="conteudo">.
 */
export default async function RootLayout({ children }: { children: ReactNode }) {
  // Renderização dinâmica: o nonce da CSP (src/proxy.ts) é novo a cada requisição.
  await connection();
  const { PAYMENTS_MODE } = serverConfig();

  return (
    <html lang="pt-BR">
      <body className="flex min-h-screen flex-col bg-bg text-text">
        <a
          href="#conteudo"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-(--z-tooltip) focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
        >
          {MESSAGES.common.skipToContent}
        </a>
        {PAYMENTS_MODE === "sandbox" ? (
          <div className="bg-warning-soft px-4 py-2 text-center text-sm text-text">
            {MESSAGES.common.sandboxBanner}
          </div>
        ) : null}
        <AuthProvider>
          <ToastProvider>{children}</ToastProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
