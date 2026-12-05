"use client";

import { useCallback, useState } from "react";
import type { OwnPost } from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import { ConfirmDialog } from "@/components/ds/dialog";
import { Badge, EmptyState, ErrorState, LoadingRegion, Skeleton } from "@/components/ds/display";
import { Table, type Column } from "@/components/ds/data";
import { useToast } from "@/components/ds/toast";
import { CreatorOnly } from "@/components/creator-only";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.posts;

export const STATUS_TONE = {
  DRAFT: "neutral",
  SCHEDULED: "info",
  PUBLISHED: "success",
  ARCHIVED: "neutral",
  REMOVED_BY_MODERATION: "error",
} as const;

export function postLabel(post: Pick<OwnPost, "title" | "body">): string {
  return post.title ?? (post.body.trim().slice(0, 60) || t.untitled);
}

function postDate(post: OwnPost): string {
  if (post.status === "SCHEDULED" && post.scheduledAt) {
    return t.scheduledFor(formatDateTime(post.scheduledAt));
  }
  if (post.publishedAt) return t.publishedOn(formatDateTime(post.publishedAt));
  return formatDateTime(post.updatedAt);
}

export function PostsList() {
  return (
    <CreatorOnly>
      {() => (
        <div className="flex w-full max-w-5xl flex-col gap-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-2">
              <h1 className="font-display text-title-md font-bold">{t.title}</h1>
              <p className="text-text-muted">{t.lead}</p>
            </div>
            <ButtonLink href="/criador/posts/novo">{t.newPost}</ButtonLink>
          </div>
          <PostsTable />
        </div>
      )}
    </CreatorOnly>
  );
}

const loadPosts = () => api<{ posts: OwnPost[] }>("/me/posts");

function PostsTable() {
  const toast = useToast();
  const { data, failed, reload } = useLoader(loadPosts);
  const [deleting, setDeleting] = useState<OwnPost | null>(null);
  const [busy, setBusy] = useState(false);

  const act = useCallback(
    async (post: OwnPost, action: "archive" | "unarchive") => {
      setBusy(true);
      try {
        await api(`/me/posts/${post.id}/${action}`, { method: "POST" });
        toast.show({ tone: "success", title: action === "archive" ? t.archived : t.unarchived });
        reload();
      } catch (error) {
        toast.show({ tone: "error", title: errorMessage(error) });
      } finally {
        setBusy(false);
      }
    },
    [reload, toast],
  );

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/me/posts/${deleting.id}`, { method: "DELETE" });
      toast.show({ tone: "success", title: t.deleted });
      setDeleting(null);
      reload();
    } catch (error) {
      toast.show({ tone: "error", title: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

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
      <LoadingRegion>
        <Skeleton className="h-64 w-full rounded-lg" />
      </LoadingRegion>
    );
  }

  const columns: Column<OwnPost>[] = [
    {
      key: "title",
      header: t.columns.title,
      cell: (post) => <span className="font-medium">{postLabel(post)}</span>,
    },
    {
      key: "status",
      header: t.columns.status,
      cell: (post) => <Badge tone={STATUS_TONE[post.status]}>{t.status[post.status]}</Badge>,
    },
    {
      key: "visibility",
      header: t.columns.visibility,
      cell: (post) => t.visibility[post.visibility],
      hideOnMobile: true,
    },
    { key: "date", header: t.columns.date, cell: postDate, hideOnMobile: true },
    {
      key: "actions",
      header: t.columns.actions,
      align: "end",
      cell: (post) => (
        <div
          className="flex flex-wrap justify-end gap-2"
          role="group"
          aria-label={t.actionsLabel(postLabel(post))}
        >
          {post.status !== "REMOVED_BY_MODERATION" ? (
            <ButtonLink
              href={`/criador/posts/${post.id}`}
              variant="secondary"
              size="sm"
              aria-label={t.editLabel(postLabel(post))}
            >
              {t.edit}
            </ButtonLink>
          ) : null}
          {post.status === "PUBLISHED" ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void act(post, "archive")}
            >
              {t.archive}
            </Button>
          ) : null}
          {post.status === "ARCHIVED" ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void act(post, "unarchive")}
            >
              {t.unarchive}
            </Button>
          ) : null}
          {post.status !== "REMOVED_BY_MODERATION" ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDeleting(post)}>
              {t.delete}
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <>
      <Table
        caption={{ text: t.title }}
        columns={columns}
        rows={data.posts}
        rowKey={(post) => post.id}
        empty={
          <EmptyState
            title={t.empty}
            action={<ButtonLink href="/criador/posts/novo">{t.newPost}</ButtonLink>}
          />
        }
      />
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => void remove()}
        title={t.deleteTitle}
        consequence={t.deleteBody}
        confirmLabel={t.delete}
        busy={busy}
      />
    </>
  );
}
