import type { Metadata } from "next";
import { ButtonLink } from "@/components/ds/button";
import { Footer, Navbar } from "@/components/layout/navbar";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.notFound;

export const metadata: Metadata = { title: t.title, robots: { index: false, follow: false } };

/**
 * 404 própria (PRODUCT_SPEC §4.1). A padrão do Next.js usa estilos inline, que a CSP
 * estrita bloqueia; esta segue o design system e a moldura da área pública.
 */
export default function NotFound() {
  return (
    <>
      <Navbar />
      <main id="conteudo" className="flex flex-1 px-4 py-16">
        <div className="mx-auto flex w-full max-w-xl flex-col items-start gap-4">
          <p className="font-display text-title-md font-bold text-text-muted">404</p>
          <h1 className="font-display text-title-md font-bold">{t.title}</h1>
          <p className="text-text-muted">{t.lead}</p>
          <ButtonLink href="/">{t.home}</ButtonLink>
        </div>
      </main>
      <Footer />
    </>
  );
}
