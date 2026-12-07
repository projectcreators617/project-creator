"use client";

/**
 * Pessoas autorizadas (§15.1): o criador registra quem dá para reconhecer nos posts, com a
 * declaração de maioridade e de autorização de imagem, e revoga quando a pessoa pedir.
 * A API guarda a autorização como prova e tira do ar os posts ligados a uma revogação.
 */
import { useState } from "react";
import type { Participant, ParticipantsResponse, RevokeParticipantResponse } from "@pc/contracts";
import { Button } from "@/components/ds/button";
import { ConfirmDialog } from "@/components/ds/dialog";
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  Skeleton,
} from "@/components/ds/display";
import { Checkbox, FormField, Input } from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { CreatorOnly } from "@/components/creator-only";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.creatorPanel.participants;

const loadParticipants = () => api<ParticipantsResponse>("/me/participants");

export function ParticipantsManager() {
  return (
    <CreatorOnly>
      {() => (
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-title-md font-bold">{t.title}</h1>
            <p className="text-text-muted">{t.lead}</p>
          </div>
          <Participants />
        </div>
      )}
    </CreatorOnly>
  );
}

function Participants() {
  const { data, failed, reload } = useLoader(loadParticipants);
  return (
    <>
      <NewParticipantForm onCreated={reload} />
      <section aria-labelledby="participants-list" className="flex flex-col gap-3">
        <h2 id="participants-list" className="font-display text-lg font-bold">
          {t.listTitle}
        </h2>
        {failed ? (
          <ErrorState
            title={t.loadError}
            action={
              <Button variant="secondary" onClick={reload}>
                {MESSAGES.common.retry}
              </Button>
            }
          />
        ) : !data ? (
          <LoadingRegion>
            <Skeleton className="h-24 w-full rounded-lg" />
          </LoadingRegion>
        ) : data.participants.length === 0 ? (
          <EmptyState title={t.empty} />
        ) : (
          <ul className="flex flex-col gap-3">
            {data.participants.map((participant) => (
              <li key={participant.id}>
                <ParticipantCard participant={participant} onRevoked={reload} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function NewParticipantForm({ onCreated }: { onCreated: () => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [adult, setAdult] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api<Participant>("/me/participants", {
        body: { participantName: name, adultDeclared: adult, authorizationDeclared: authorized },
      });
      toast.show({ tone: "success", title: t.created });
      setName("");
      setAdult(false);
      setAuthorized(false);
      onCreated();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card padding="lg">
      <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
        <h2 className="font-display text-lg font-bold">{t.formTitle}</h2>
        {error ? <Alert kind="error">{error}</Alert> : null}
        <FormField id="participant-name" label={t.nameLabel} required>
          {(control) => (
            <Input
              {...control}
              maxLength={120}
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </FormField>
        <Checkbox
          id="participant-adult"
          label={t.adultLabel}
          checked={adult}
          onChange={(event) => setAdult(event.target.checked)}
        />
        <Checkbox
          id="participant-authorization"
          label={t.authorizationLabel}
          checked={authorized}
          onChange={(event) => setAuthorized(event.target.checked)}
        />
        <Button
          type="submit"
          className="self-start"
          loading={busy}
          disabled={!name.trim() || !adult || !authorized}
        >
          {t.submit}
        </Button>
      </form>
    </Card>
  );
}

function ParticipantCard({
  participant,
  onRevoked,
}: {
  participant: Participant;
  onRevoked: () => void;
}) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function revoke() {
    setBusy(true);
    try {
      const result = await api<RevokeParticipantResponse>(
        `/me/participants/${participant.id}/revoke`,
        { method: "POST" },
      );
      toast.show({ tone: "success", title: t.revoked(result.archivedPosts) });
      setConfirming(false);
      onRevoked();
    } catch (failure) {
      toast.show({ tone: "error", title: errorMessage(failure) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-col gap-1">
        <p className="font-semibold">{participant.participantName}</p>
        <p className="text-sm text-text-muted">
          {participant.revokedAt
            ? t.revokedAt(formatDateTime(participant.revokedAt))
            : t.registeredAt(formatDateTime(participant.createdAt))}
          {" · "}
          {t.posts(participant.postCount)}
        </p>
      </div>
      {participant.revokedAt ? (
        <Badge tone="neutral">{MESSAGES.posts.editor.participantRevoked}</Badge>
      ) : (
        <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
          {t.revoke}
        </Button>
      )}
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => void revoke()}
        title={t.revokeTitle}
        consequence={t.revokeBody(participant.participantName)}
        confirmLabel={t.revokeConfirm}
        busy={busy}
      />
    </Card>
  );
}
