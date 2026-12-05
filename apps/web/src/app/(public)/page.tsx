import { BRAND } from "@pc/contracts";
import { ButtonLink } from "@/components/ds/button";
import { MESSAGES } from "@/messages/pt-BR";

export default function HomePage() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5 py-6 sm:py-12">
      <p className="text-sm font-semibold tracking-wide text-brand uppercase">{BRAND.name}</p>
      <h1 className="font-display text-title-lg font-extrabold sm:text-[2.75rem] sm:leading-tight">
        {MESSAGES.home.title}
      </h1>
      <p className="text-lg text-text-muted">{MESSAGES.home.lead}</p>
      <div className="flex flex-wrap gap-3">
        <ButtonLink href="/criar-conta">{MESSAGES.nav.register}</ButtonLink>
        <ButtonLink href="/entrar" variant="secondary">
          {MESSAGES.nav.login}
        </ButtonLink>
      </div>
      <p className="text-sm text-text-muted">{MESSAGES.home.adultsOnly}</p>
    </div>
  );
}
