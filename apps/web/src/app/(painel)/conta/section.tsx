import type { ReactNode } from "react";
import { Card } from "@/components/ds/display";

/** Bloco da página de conta: um card por assunto, com título h2. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card padding="lg" className="flex flex-col gap-4">
      <section className="flex flex-col gap-4">
        <h2 className="font-display text-title-sm font-bold">{title}</h2>
        {children}
      </section>
    </Card>
  );
}
