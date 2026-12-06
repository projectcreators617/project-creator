"use client";

import { useCallback, useState } from "react";
import type { CreatorPostsResponse, PublicPost } from "@pc/contracts";
import { Button } from "@/components/ds/button";
import {
  EmptyState,
  ErrorState,
  LockedContent,
  LoadingRegion,
  Skeleton,
} from "@/components/ds/display";
import { ReportButton } from "@/components/engagement/report-button";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatDate } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.publicProfile;

/**
 * Posts do perfil. A primeira página chega do servidor como visitante (para buscadores);
 * com sessão aberta, é buscada de novo com o cookie, e a API libera o que a pessoa pode
 * ver (o próprio criador e quem assina um plano que libera o post).
 */
export function CreatorPosts({
  handle,
  initial,
  plans,
}: {
  handle: string;
  initial: CreatorPostsResponse;
  /** Planos à venda: o post bloqueado oferece o caminho para assinar. */
  plans: SellingPlan[];
}) {
  const { state } = useAuth();
  if (state.status === "loading") {
    return <Feed key="anon" handle={handle} initial={initial} plans={plans} />;
  }
  const viewer = state.status === "authenticated" ? state.user.id : "anon";
  return (
    <Feed key={viewer} handle={handle} initial={viewer === "anon" ? initial : null} plans={plans} />
  );
}

type SellingPlan = { id: string; name: string };

function Feed({
  handle,
  initial,
  plans,
}: {
  handle: string;
  initial: CreatorPostsResponse | null;
  plans: SellingPlan[];
}) {
  const path = `/creators/${encodeURIComponent(handle)}/posts`;
  const fetcher = useCallback(
    () => (initial ? Promise.resolve(initial) : api<CreatorPostsResponse>(path)),
    [initial, path],
  );
  const { data, failed, reload } = useLoader(fetcher);
  const [more, setMore] = useState<CreatorPostsResponse | null>(null);
  const [replaced, setReplaced] = useState<Record<string, PublicPost>>({});
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);

  if (failed) {
    return (
      <ErrorState
        title={t.loadError}
        action={
          <Button variant="secondary" onClick={reload}>
            {MESSAGES.common.retry}
          </Button>
        }
      />
    );
  }
  if (!data) {
    return (
      <LoadingRegion className="flex flex-col gap-4">
        <Skeleton className="h-48 w-full rounded-lg" />
      </LoadingRegion>
    );
  }

  const posts = [...data.posts, ...(more?.posts ?? [])].map((post) => replaced[post.id] ?? post);
  const nextBefore = more ? more.nextBefore : data.nextBefore;

  async function loadMore() {
    if (!nextBefore) return;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const page = await api<CreatorPostsResponse>(
        `${path}?before=${encodeURIComponent(nextBefore)}`,
      );
      setMore((current) => ({
        posts: [...(current?.posts ?? []), ...page.posts],
        nextBefore: page.nextBefore,
      }));
    } catch {
      setMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  /** URLs assinadas expiram em minutos: se uma imagem falhar, busca o post de novo (uma vez). */
  const refresh = async (post: PublicPost) => {
    if (replaced[post.id]) return;
    try {
      const fresh = await api<PublicPost>(`/posts/${post.id}`);
      setReplaced((current) => ({ ...current, [post.id]: fresh }));
    } catch {
      // Post saiu do ar ou rede caiu: a imagem continua sem carregar, o resto da página segue.
      setReplaced((current) => ({ ...current, [post.id]: post }));
    }
  };

  if (posts.length === 0) return <EmptyState title={t.noPosts} headingLevel={3} />;
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-4">
        {posts.map((post) => (
          <li key={post.id}>
            <PostCard
              post={post}
              onMediaError={() => void refresh(post)}
              subscribe={subscribeLink(post, plans)}
            />
          </li>
        ))}
      </ul>
      {moreFailed ? <ErrorState title={t.loadError} /> : null}
      {nextBefore ? (
        <div>
          <Button variant="secondary" loading={loadingMore} onClick={() => void loadMore()}>
            {t.loadMore}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Caminho para liberar o post: o plano certo (posts por plano) ou a lista de planos. */
function subscribeLink(
  post: PublicPost,
  plans: SellingPlan[],
): { href: string; planName?: string } | null {
  if (!post.locked || plans.length === 0) return null;
  if (post.visibility === "PLANS") {
    const plan = plans.find((item) => post.plans.some((allowed) => allowed.id === item.id));
    return plan ? { href: `/assinar/${plan.id}`, planName: plan.name } : null;
  }
  return { href: "#perfil-planos" };
}

export function PostCard({
  post,
  onMediaError,
  subscribe = null,
}: {
  post: PublicPost;
  onMediaError: () => void;
  subscribe?: { href: string; planName?: string } | null;
}) {
  const [revealed, setRevealed] = useState(false);
  const date = <time dateTime={post.publishedAt}>{formatDate(post.publishedAt)}</time>;

  // Post bloqueado também pode ser denunciado: a prévia é pública.
  const report = (
    <div className="flex justify-end">
      <ReportButton target={{ type: "POST", postId: post.id }} label={t.reportPost} />
    </div>
  );

  if (post.locked) {
    return (
      <div className="flex flex-col gap-1">
        <LockedContent
          title={post.preview?.title ?? t.lockedFallbackTitle}
          {...(post.preview?.text ? { teaser: post.preview.text } : {})}
          imageUrl={post.preview?.imageUrl ?? null}
          meta={date}
          {...(subscribe ? { subscribeHref: subscribe.href } : {})}
          {...(subscribe?.planName ? { planName: subscribe.planName } : {})}
        />
        {report}
      </div>
    );
  }

  const hidden = post.rating === "SENSITIVE" && !revealed;
  return (
    <article className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <p className="text-caption text-text-muted">{date}</p>
      {post.title ? <h3 className="font-display text-title-sm font-bold">{post.title}</h3> : null}
      {hidden ? (
        <div className="flex flex-col items-start gap-2 rounded-md bg-surface-muted p-4">
          <p className="font-semibold">{t.sensitiveTitle}</p>
          <p className="text-text-muted">{t.sensitiveBody}</p>
          <Button variant="secondary" size="sm" onClick={() => setRevealed(true)}>
            {t.showSensitive}
          </Button>
        </div>
      ) : (
        <>
          {post.bodyHtml ? (
            <div
              className="flex flex-col gap-3 [&_a]:font-medium [&_a]:text-brand [&_a]:underline [&_ul]:list-disc [&_ul]:pl-6"
              // HTML gerado e sanitizado pela API com lista de permissão (§13).
              dangerouslySetInnerHTML={{ __html: post.bodyHtml }}
            />
          ) : null}
          {post.media.length > 0 ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {post.media.map((item, index) =>
                item.kind === "VIDEO" ? (
                  <video
                    key={item.id}
                    src={item.url}
                    // Capa escolhida pelo criador (D64); sem ela, o navegador mostra o 1º quadro.
                    poster={item.posterUrl ?? undefined}
                    controls
                    preload="metadata"
                    aria-label={t.videoLabel}
                    className="w-full rounded-md bg-text"
                    onError={onMediaError}
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- URL assinada e curta da API
                  <img
                    key={item.id}
                    src={item.url}
                    alt={t.imageAlt(index + 1, post.media.length)}
                    loading="lazy"
                    {...(item.width && item.height
                      ? { width: item.width, height: item.height }
                      : {})}
                    className="h-auto w-full rounded-md object-cover"
                    onError={onMediaError}
                  />
                ),
              )}
            </div>
          ) : null}
        </>
      )}
      {report}
    </article>
  );
}
