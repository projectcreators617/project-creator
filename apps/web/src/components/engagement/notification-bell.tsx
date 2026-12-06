"use client";

/**
 * Sino da central de notificações (§11): leva a /conta/notificacoes e mostra quantos
 * avisos estão sem leitura. Atualiza a cada minuto, ao voltar à aba e quando a central
 * marca avisos como lidos.
 */
import Link from "next/link";
import { useCallback, useEffect } from "react";
import type { UnreadCountResponse } from "@pc/contracts";
import { IconBell } from "@/components/ds/icons";
import { api } from "@/lib/api";
import { useLoader } from "@/lib/use-loader";
import { cx } from "@/components/ds/cx";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.engagement.notifications;
const REFRESH_MS = 60_000;

/** Evento disparado pela central depois de marcar avisos como lidos. */
export const NOTIFICATIONS_CHANGED = "pc:notifications-changed";

const loadCount = () => api<UnreadCountResponse>("/me/notifications/unread-count");

export function NotificationBell({ className }: { className?: string }) {
  const { data, reload } = useLoader(loadCount);
  const refresh = useCallback(() => {
    if (document.visibilityState === "visible") reload();
  }, [reload]);

  useEffect(() => {
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener(NOTIFICATIONS_CHANGED, reload);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener(NOTIFICATIONS_CHANGED, reload);
    };
  }, [refresh, reload]);

  const unread = data?.unreadCount ?? 0;
  return (
    <Link
      href="/conta/notificacoes"
      aria-label={unread > 0 ? t.bellUnread(unread) : t.bell}
      className={cx(
        "relative inline-flex size-11 items-center justify-center rounded-md hover:bg-surface-muted",
        className,
      )}
    >
      <IconBell />
      {unread > 0 ? (
        <span
          aria-hidden="true"
          className="absolute top-1 right-1 inline-flex min-w-5 items-center justify-center rounded-full bg-brand px-1 text-caption font-bold text-on-brand tabular-nums"
        >
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </Link>
  );
}
