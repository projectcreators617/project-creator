import Link from "next/link";
import { BRAND, type Category } from "@pc/contracts";
import { ButtonLink } from "@/components/ds/button";
import { fetchPublic } from "@/lib/server-api";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.home;

export default async function HomePage() {
  const data = await fetchPublic<{ categories: Category[] }>("/categories");
  const categories = data?.categories ?? [];
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-12 py-6 sm:py-12">
      <section className="flex max-w-2xl flex-col gap-5">
        <p className="text-sm font-semibold tracking-wide text-brand uppercase">{BRAND.name}</p>
        <h1 className="font-display text-title-lg font-extrabold sm:text-[2.75rem] sm:leading-tight">
          {t.title}
        </h1>
        <p className="text-lg text-text-muted">{t.lead}</p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink href="/explorar">{t.explore}</ButtonLink>
          <ButtonLink href="/criar-conta" variant="secondary">
            {MESSAGES.nav.register}
          </ButtonLink>
        </div>
        <p className="text-sm text-text-muted">{t.adultsOnly}</p>
      </section>

      {categories.length > 0 ? (
        <section aria-labelledby="home-categorias" className="flex flex-col gap-4">
          <h2 id="home-categorias" className="font-display text-title-sm font-bold">
            {t.categoriesTitle}
          </h2>
          <ul className="flex flex-wrap gap-2">
            {categories.map((category) => (
              <li key={category.slug}>
                <Link
                  href={`/categorias/${category.slug}`}
                  className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 font-semibold hover:border-brand hover:text-brand"
                >
                  {category.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="flex flex-col items-start gap-3 rounded-lg border border-border bg-surface p-6">
        <h2 className="font-display text-title-sm font-bold">{t.becomeCreatorTitle}</h2>
        <p className="text-text-muted">{t.becomeCreatorLead}</p>
        <ButtonLink href="/conta/criador" variant="secondary">
          {t.becomeCreator}
        </ButtonLink>
      </section>
    </div>
  );
}
