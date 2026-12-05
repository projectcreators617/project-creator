import type { ReactNode } from "react";
import { MESSAGES } from "@/messages/pt-BR";

/** Página jurídica provisória (DECISIONS D70): marcada como rascunho até o texto final. */
export function LegalDraft({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mx-auto flex max-w-2xl flex-col gap-4 text-text-muted">
      <p className="rounded-md border-2 border-error px-3 py-2 text-center font-bold text-error">
        {MESSAGES.legal.draftNotice}
      </p>
      <h1 className="font-display text-title-md font-bold text-text">{title}</h1>
      <p className="text-sm text-text-muted">{MESSAGES.legal.version}</p>
      {children}
    </article>
  );
}
