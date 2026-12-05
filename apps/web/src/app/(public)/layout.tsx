import type { ReactNode } from "react";
import { Footer, Navbar } from "@/components/layout/navbar";

/** Área pública: barra superior, conteúdo e rodapé com os documentos. */
export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Navbar />
      <main id="conteudo" className="flex-1 px-4 py-10">
        {children}
      </main>
      <Footer />
    </>
  );
}
