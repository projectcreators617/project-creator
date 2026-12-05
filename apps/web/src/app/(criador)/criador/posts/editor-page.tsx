"use client";

import { useCallback } from "react";
import type { OwnPost } from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import { ErrorState, LoadingRegion, Skeleton } from "@/components/ds/display";
import { CreatorOnly } from "@/components/creator-only";
import { api, ApiError } from "@/lib/api";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";
import { PostEditor } from "./post-editor";

const t = MESSAGES.posts.editor;

/** Moldura das telas de novo post e de edição. */
export function EditorPage({ postId }: { postId: string | null }) {
  return (
    <CreatorOnly>
      {() => (
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-title-md font-bold">
              {postId ? t.editTitle : t.newTitle}
            </h1>
            <div>
              <ButtonLink href="/criador/posts" variant="ghost" size="sm">
                {t.back}
              </ButtonLink>
            </div>
          </div>
          {postId ? <ExistingPost postId={postId} /> : <PostEditor initial={null} />}
        </div>
      )}
    </CreatorOnly>
  );
}

function ExistingPost({ postId }: { postId: string }) {
  const fetcher = useCallback(async (): Promise<OwnPost | null> => {
    try {
      return await api<OwnPost>(`/me/posts/${postId}`);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null;
      throw error;
    }
  }, [postId]);
  const { data, failed, reload } = useLoader(fetcher);
  if (failed) {
    return (
      <ErrorState
        title={MESSAGES.posts.loadError}
        action={
          <Button variant="secondary" onClick={reload}>
            {MESSAGES.common.retry}
          </Button>
        }
      />
    );
  }
  if (data === undefined) {
    return (
      <LoadingRegion>
        <Skeleton className="h-96 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  if (data === null) return <ErrorState title={t.notFound} />;
  // key: trocar de post recria o formulário com os valores certos.
  return <PostEditor key={data.id} initial={data} />;
}
