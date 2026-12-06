"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import type { Notification, NotificationsResponse, UnreadCountResponse } from "@pc/contracts";
import { Button } from "@/components/ds/button";
import { Card, EmptyState, ErrorState, LoadingRegion, Skeleton } from "@/components/ds/display";
import { cx } from "@/components/ds/cx";
import { useToast } from "@/components/ds/toast";
import { NOTIFICATIONS_CHANGED } from "@/components/engagement/notification-bell";
import { SignedIn } from "@/components/signed-in";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.engagement.notifications;

const loadFirst = () => api<NotificationsResponse>("/me/notifications");

export function NotificationsView() {
  return <SignedIn>{() => <Center />}</SignedIn>;
}

function Center() {
  const toast = useToast();
  const { data, failed, reload } = useLoader(loadFirst);
  // Páginas seguintes e leituras feitas aqui, sobre a primeira página carregada.
  const [extra, setExtra] = useState<{ items: Notification[]; next: string | null } | null>(null);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [allRead, setAllRead] = useState(false);
  const [busy, setBusy] = useState(false);

  const changed = useCallback(() => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED)), []);

  if (failed && !data) {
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
      <LoadingRegion>
        <Skeleton className="h-8 w-56" />
        <Skeleton className="mt-6 h-40 w-full rounded-lg" />
      </LoadingRegion>
    );
  }

  const items = [...data.notifications, ...(extra?.items ?? [])];
  const next = extra ? extra.next : data.nextBefore;
  const isRead = (item: Notification) => allRead || item.readAt !== null || readIds.has(item.id);
  const unread = items.filter((item) => !isRead(item)).length;

  async function markRead(item: Notification) {
    if (isRead(item)) return;
    setReadIds((previous) => new Set(previous).add(item.id));
    try {
      await api<UnreadCountResponse>(`/me/notifications/${item.id}/read`, { method: "POST" });
      changed();
    } catch {
      // A leitura é só uma marcação: se falhar, o aviso volta a aparecer como não lido.
      setReadIds((previous) => {
        const copy = new Set(previous);
        copy.delete(item.id);
        return copy;
      });
    }
  }

  async function markAll() {
    setBusy(true);
    try {
      await api<UnreadCountResponse>("/me/notifications/read-all", { method: "POST" });
      setAllRead(true);
      changed();
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  async function loadMore() {
    if (!next) return;
    setBusy(true);
    try {
      const page = await api<NotificationsResponse>(`/me/notifications?before=${next}`);
      setExtra((previous) => ({
        items: [...(previous?.items ?? []), ...page.notifications],
        next: page.nextBefore,
      }));
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex w-full max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-title-md font-bold">{t.title}</h1>
          <p className="text-text-muted" aria-live="polite">
            {unread > 0 ? t.unreadSummary(unread) : t.allReadSummary}
          </p>
        </div>
        {unread > 0 ? (
          <Button variant="secondary" loading={busy} onClick={() => void markAll()}>
            {t.markAll}
          </Button>
        ) : null}
      </div>
      {items.length === 0 ? (
        <EmptyState title={t.empty} description={t.emptyHint} />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((item) => {
            const read = isRead(item);
            return (
              <li key={item.id}>
                <Card className={cx("flex flex-col gap-2", !read && "border-l-4 border-l-brand")}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="font-display text-base font-bold">
                      {read ? null : <span className="sr-only">{t.unreadLabel}: </span>}
                      {item.title}
                    </h2>
                    <time className="text-sm text-text-muted" dateTime={item.createdAt}>
                      {formatDateTime(item.createdAt)}
                    </time>
                  </div>
                  <p>{item.body}</p>
                  <div className="flex flex-wrap gap-3">
                    {item.link ? (
                      <Link
                        href={item.link}
                        onClick={() => void markRead(item)}
                        className="font-semibold text-brand underline underline-offset-2"
                      >
                        {t.open}
                      </Link>
                    ) : null}
                    {read ? null : (
                      <Button variant="ghost" size="sm" onClick={() => void markRead(item)}>
                        {t.markRead}
                      </Button>
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {next ? (
        <div>
          <Button variant="secondary" loading={busy} onClick={() => void loadMore()}>
            {t.loadMore}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
