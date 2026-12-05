import type { ReactNode } from "react";
import { MESSAGES } from "@/messages/pt-BR";

/** Página jurídica provisória (DECISIONS D70): marcada como rascunho até o texto final. */
export function LegalDraft({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mx-auto flex max-w-2xl flex-col gap-4 text-neutral-800">
      <p className="rounded-md border-2 border-red-700 px-3 py-2 text-center font-bold text-red-800">
        {MESSAGES.legal.draftNotice}
      </p>
      <h1 className="text-2xl font-semibold text-neutral-900">{title}</h1>
      <p className="text-sm text-neutral-600">{MESSAGES.legal.version}</p>
      {children}
    </article>
  );
}
