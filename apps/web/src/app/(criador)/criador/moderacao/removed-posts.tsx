"use client";

/**
 * Retiradas e contestação (§15.2): o criador vê os posts retirados pela moderação, com o
 * motivo, e contesta uma vez dentro do prazo configurado. A API confere dono, prazo e
 * duplicidade; outra pessoa da moderação decide.
 */
import { useState } from "react";
import type { AppealStatus, RemovedPost, RemovedPostsResponse } from "@pc/contracts";
import { Button } from "@/components/ds/button";
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  Skeleton,
  type BadgeTone,
} from "@/components/ds/display";
import { FormField, Textarea } from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { CreatorOnly } from "@/components/creator-only";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.creatorPanel.moderation;

const APPEAL_TONE: Record<AppealStatus, BadgeTone> = {
  PENDING: "warning",
  UPHELD: "neutral",
  REVERSED: "success",
};

const loadRemoved = () => api<RemovedPostsResponse>("/me/creator/removed-posts");

export function RemovedPosts() {
  return (
    <CreatorOnly>
      {() => (
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-title-md font-bold">{t.title}</h1>
            <p className="text-text-muted">{t.lead}</p>
          </div>
          <RemovedList />
        </div>
      )}
    </CreatorOnly>
  );
}

function RemovedList() {
  const { data, failed, reload } = useLoader(loadRemoved);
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
        <Skeleton className="h-40 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  if (data.posts.length === 0) return <EmptyState title={t.empty} />;
  return (
    <ul className="flex flex-col gap-3">
      {data.posts.map((post) => (
        <li key={post.reportId}>
          <RemovedCard post={post} onAppealed={reload} />
        </li>
      ))}
    </ul>
  );
}

function RemovedCard({ post, onAppealed }: { post: RemovedPost; onAppealed: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fieldId = `appeal-${post.reportId}`;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api<RemovedPostsResponse>(`/me/creator/removed-posts/${post.reportId}/appeal`, {
        body: { reason },
      });
      toast.show({ tone: "success", title: t.sent });
      onAppealed();
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-base font-bold">{post.title ?? t.untitled}</h2>
        {post.appeal ? (
          <Badge tone={APPEAL_TONE[post.appeal.status]}>{t.appealStatus[post.appeal.status]}</Badge>
        ) : null}
      </div>
      <p className="text-sm text-text-muted">{t.removedAt(formatDateTime(post.removedAt))}</p>
      {post.removalNote ? (
        <p className="text-sm">
          <span className="font-semibold">{t.removalNote}</span> {post.removalNote}
        </p>
      ) : null}
      {post.appeal ? (
        <>
          <p className="text-sm whitespace-pre-wrap">
            <span className="font-semibold">{t.yourReason}</span> {post.appeal.reason}
          </p>
          {post.appeal.decisionNote ? (
            <p className="text-sm">
              <span className="font-semibold">{t.answer}</span> {post.appeal.decisionNote}
            </p>
          ) : null}
        </>
      ) : post.canAppeal ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-muted">
            {t.deadline(formatDateTime(post.appealDeadline))}
          </p>
          {error ? <Alert kind="error">{error}</Alert> : null}
          <FormField id={fieldId} label={t.reasonLabel} hint={t.reasonHint} required>
            {(control) => (
              <Textarea
                {...control}
                rows={4}
                maxLength={2000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            )}
          </FormField>
          <Button
            className="self-start"
            loading={busy}
            disabled={reason.trim().length < 10}
            onClick={() => void submit()}
          >
            {t.submit}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-text-muted">{t.closed}</p>
      )}
    </Card>
  );
}
