/**
 * Lista de criadores da descoberta (busca e categorias), renderizada no servidor: links
 * normais, que buscadores seguem e funcionam sem JavaScript.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import type { CreatorCard } from "@pc/contracts";
import { ButtonLink } from "@/components/ds/button";
import { Avatar, Badge, EmptyState } from "@/components/ds/display";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.discovery;

export function CreatorResults({
  creators,
  page,
  hasMore,
  hrefForPage,
  emptyTitle,
  emptyDescription,
}: {
  creators: CreatorCard[];
  page: number;
  hasMore: boolean;
  hrefForPage: (page: number) => string;
  emptyTitle: string;
  emptyDescription?: ReactNode;
}) {
  if (creators.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }
  return (
    <div className="flex flex-col gap-6">
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {creators.map((creator) => (
          <li key={creator.handle}>
            <CreatorCardView creator={creator} />
          </li>
        ))}
      </ul>
      {page > 1 || hasMore ? (
        <nav aria-label={t.pagination} className="flex flex-wrap items-center gap-3">
          {page > 1 ? (
            <ButtonLink href={hrefForPage(page - 1)} variant="secondary" rel="prev">
              {t.previous}
            </ButtonLink>
          ) : null}
          <span className="text-text-muted">{t.page(page)}</span>
          {hasMore ? (
            <ButtonLink href={hrefForPage(page + 1)} variant="secondary" rel="next">
              {t.next}
            </ButtonLink>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

function CreatorCardView({ creator }: { creator: CreatorCard }) {
  return (
    <article className="relative flex h-full flex-col gap-3 rounded-lg border border-border bg-surface p-[1.125rem] focus-within:ring-2 focus-within:ring-brand hover:border-border-strong">
      <div className="flex items-center gap-3">
        <Avatar name={creator.publicName} src={creator.avatarUrl} />
        <div className="flex min-w-0 flex-col">
          <h3 className="truncate font-display text-base font-bold">
            {/* O link cobre o cartão inteiro; o foco aparece no contorno do cartão. */}
            <Link
              href={`/@${creator.handle}`}
              className="outline-none after:absolute after:inset-0 after:rounded-lg"
            >
              {creator.publicName}
            </Link>
          </h3>
          <p className="truncate text-sm text-text-muted">@{creator.handle}</p>
        </div>
      </div>
      {creator.bioExcerpt ? <p className="text-[0.9375rem]">{creator.bioExcerpt}</p> : null}
      {creator.categories.length > 0 ? (
        <ul
          aria-label={t.categoriesOf(creator.publicName)}
          className="mt-auto flex flex-wrap gap-2"
        >
          {creator.categories.map((category) => (
            <li key={category.slug}>
              <Badge>{category.name}</Badge>
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}
