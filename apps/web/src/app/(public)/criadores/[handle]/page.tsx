import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import type { CreatorPostsResponse, PublicCreator, PublicPlan } from "@pc/contracts";
import { Avatar, Badge } from "@/components/ds/display";
import { fetchPublic } from "@/lib/server-api";
import { serverConfig } from "@/lib/server-config";
import { publicRobots } from "@/lib/seo";
import { MESSAGES } from "@/messages/pt-BR";
import { FavoriteButton } from "@/components/engagement/favorite-button";
import { ReportButton } from "@/components/engagement/report-button";
import { PublicPlans } from "@/components/plans/public-plans";
import { CreatorPosts } from "./creator-posts";

const t = MESSAGES.publicProfile;

/**
 * Página pública do criador (PRODUCT_SPEC §4.1), servida em /@handle (rewrite em
 * next.config.ts). Renderizada no servidor para buscadores e prévias de link.
 */
type Props = { params: Promise<{ handle: string }> };

// Uma busca por requisição, compartilhada entre os metadados e a página.
const loadCreator = cache(async (handle: string) =>
  /^[a-z0-9_]{3,30}$/i.test(handle)
    ? fetchPublic<PublicCreator>(`/creators/${encodeURIComponent(handle)}`)
    : null,
);

function absolute(path: string | null): string | undefined {
  return path ? new URL(path, serverConfig().APP_WEB_URL).toString() : undefined;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const creator = await loadCreator((await params).handle);
  if (!creator) return {};
  const title = `${creator.publicName} (@${creator.handle})`;
  const description = creator.bio?.slice(0, 160) ?? t.description(creator.publicName);
  const image = absolute(creator.coverUrl ?? creator.avatarUrl);
  return {
    title,
    description,
    alternates: { canonical: absolute(`/@${creator.handle}`) },
    // Perfil em configuração abre pelo link, mas não entra em buscadores.
    robots: publicRobots({ index: !creator.onboarding, follow: !creator.onboarding }),
    openGraph: {
      type: "profile",
      title,
      description,
      url: absolute(`/@${creator.handle}`),
      ...(image ? { images: [{ url: image }] } : {}),
    },
  };
}

export default async function PublicCreatorPage({ params }: Props) {
  const creator = await loadCreator((await params).handle);
  if (!creator) notFound();
  // Primeira página como visitante; a sessão (se houver) é aplicada no navegador.
  const path = `/creators/${encodeURIComponent(creator.handle)}`;
  const [posts, plans] = await Promise.all([
    fetchPublic<CreatorPostsResponse>(`${path}/posts`),
    fetchPublic<{ plans: PublicPlan[] }>(`${path}/plans`),
  ]);

  return (
    <article className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <header className="flex flex-col gap-4">
        {creator.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- imagem do armazenamento, servida pela API
          <img
            src={creator.coverUrl}
            alt=""
            className="aspect-[3/1] w-full rounded-lg border border-border object-cover"
          />
        ) : (
          <div aria-hidden="true" className="aspect-[4/1] w-full rounded-lg bg-brand-soft" />
        )}
        <div className="flex flex-wrap items-end gap-4 px-2">
          <Avatar
            name={creator.publicName}
            src={creator.avatarUrl}
            size="lg"
            className="-mt-12 ring-4 ring-bg"
          />
          <div className="flex flex-col">
            <h1 className="font-display text-title-md font-bold">{creator.publicName}</h1>
            <p className="text-text-muted">@{creator.handle}</p>
          </div>
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-2 px-2">
        <FavoriteButton handle={creator.handle} />
        <ReportButton
          target={{ type: "PROFILE", handle: creator.handle }}
          label={t.reportProfile}
        />
      </div>
      {creator.onboarding ? <p className="px-2 text-text-muted">{t.onboarding}</p> : null}
      {creator.bio ? <p className="px-2 whitespace-pre-line">{creator.bio}</p> : null}
      {creator.categories.length > 0 ? (
        <section className="flex flex-col gap-2 px-2" aria-labelledby="perfil-categorias">
          <h2 id="perfil-categorias" className="text-sm font-semibold text-text-muted">
            {t.categories}
          </h2>
          <ul className="flex flex-wrap gap-2">
            {creator.categories.map((category) => (
              <li key={category.slug}>
                <Badge>{category.name}</Badge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {creator.links.length > 0 ? (
        <section className="flex flex-col gap-2 px-2" aria-labelledby="perfil-links">
          <h2 id="perfil-links" className="text-sm font-semibold text-text-muted">
            {t.links}
          </h2>
          <ul aria-label={t.linksLabel(creator.publicName)} className="flex flex-col gap-1">
            {creator.links.map((link) => (
              <li key={link.url}>
                {/* Link de terceiro: sem repassar a página de origem nem dar crédito de SEO. */}
                <a
                  href={link.url}
                  target="_blank"
                  rel="nofollow ugc noopener noreferrer"
                  className="font-medium text-brand underline underline-offset-2 hover:text-text"
                >
                  {link.label}
                  <span className="sr-only"> {t.external}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {plans && plans.plans.length > 0 ? (
        <section className="flex flex-col gap-4 px-2" aria-labelledby="perfil-planos">
          <h2 id="perfil-planos" className="font-display text-title-sm font-bold">
            {t.plansTitle}
          </h2>
          <PublicPlans plans={plans.plans} />
        </section>
      ) : null}
      <section className="flex flex-col gap-4 px-2" aria-labelledby="perfil-posts">
        <h2 id="perfil-posts" className="font-display text-title-sm font-bold">
          {t.postsTitle}
        </h2>
        <CreatorPosts
          handle={creator.handle}
          initial={posts ?? { posts: [], nextBefore: null }}
          plans={plans?.plans ?? []}
        />
      </section>
    </article>
  );
}
