"use client";

/**
 * Lançamento controlado (Fase 6): liga ou desliga o cadastro só para convidados e mantém a
 * lista de e-mails. Só SUPER_ADMIN; a API confere a permissão e audita cada mudança.
 */
import { useState } from "react";
import type { AddSignupInvitesResponse, AdminAccessResponse, SignupInvite } from "@pc/contracts";
import { AdminOnly, useAdminPermission } from "@/components/admin-only";
import { Button } from "@/components/ds/button";
import { Table, type Column } from "@/components/ds/data";
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingRegion,
  Skeleton,
} from "@/components/ds/display";
import { FormField, Input, Textarea } from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.admin.access;
const loadAccess = () => api<AdminAccessResponse>("/admin/access");

/** Um e-mail por linha, ou separados por vírgula, ponto e vírgula ou espaço. */
export function parseEmails(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
}

export function AccessAdmin() {
  return (
    <AdminOnly>
      <div className="flex w-full max-w-4xl flex-col gap-8">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-title-md font-bold">{t.title}</h1>
          <p className="text-text-muted">{t.lead}</p>
        </div>
        <AccessBody />
      </div>
    </AdminOnly>
  );
}

function AccessBody() {
  const canManage = useAdminPermission("settings.manage");
  const { data, failed, reload } = useLoader(loadAccess);
  if (!canManage) return <Alert kind="info">{t.superAdminOnly}</Alert>;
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
  return (
    <>
      <ModeCard inviteOnly={data.inviteOnly} onChanged={reload} />
      <AddInvitesCard onAdded={reload} />
      <InvitesTable invites={data.invites} onChanged={reload} />
    </>
  );
}

function ModeCard({ inviteOnly, onChanged }: { inviteOnly: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      await api<AdminAccessResponse>("/admin/access/invite-only", {
        method: "PUT",
        body: { enabled: !inviteOnly, reason },
      });
      setReason("");
      toast.show({ tone: "success", title: inviteOnly ? t.openedToast : t.closedToast });
      onChanged();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card padding="lg" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-title-sm font-bold">{t.modeTitle}</h2>
        <Badge tone={inviteOnly ? "warning" : "success"}>
          {inviteOnly ? t.modeInviteOnly : t.modeOpen}
        </Badge>
      </div>
      <p className="text-sm text-text-muted">
        {inviteOnly ? t.modeInviteOnlyHint : t.modeOpenHint}
      </p>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <FormField id="access-reason" label={t.reasonLabel} hint={t.reasonHint} required>
        {(control) => (
          <Textarea
            {...control}
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </FormField>
      <Button
        className="self-start"
        variant={inviteOnly ? "primary" : "secondary"}
        loading={busy}
        disabled={reason.trim().length < 10}
        onClick={() => void toggle()}
      >
        {inviteOnly ? t.open : t.close}
      </Button>
    </Card>
  );
}

function AddInvitesCard({ onAdded }: { onAdded: () => void }) {
  const toast = useToast();
  const [emails, setEmails] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const parsed = parseEmails(emails);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await api<AddSignupInvitesResponse>("/admin/access/invites", {
        body: { emails: parsed, note },
      });
      setEmails("");
      setNote("");
      toast.show({ tone: "success", title: t.added(result.added, result.unchanged) });
      onAdded();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card padding="lg">
      <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)} noValidate>
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-title-sm font-bold">{t.addTitle}</h2>
          <p className="text-sm text-text-muted">{t.addLead}</p>
        </div>
        {error ? <Alert kind="error">{error}</Alert> : null}
        <FormField id="access-emails" label={t.emailsLabel} hint={t.emailsHint} required>
          {(control) => (
            <Textarea
              {...control}
              rows={4}
              value={emails}
              onChange={(event) => setEmails(event.target.value)}
            />
          )}
        </FormField>
        <FormField id="access-note" label={t.noteLabel} optionalLabel={t.optional}>
          {(control) => (
            <Input
              {...control}
              maxLength={200}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          )}
        </FormField>
        <Button type="submit" className="self-start" loading={busy} disabled={parsed.length === 0}>
          {t.addSubmit(parsed.length)}
        </Button>
      </form>
    </Card>
  );
}

function InvitesTable({ invites, onChanged }: { invites: SignupInvite[]; onChanged: () => void }) {
  const toast = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function revoke(invite: SignupInvite) {
    setBusyId(invite.id);
    try {
      await api(`/admin/access/invites/${invite.id}/revoke`, { method: "POST" });
      toast.show({ tone: "success", title: t.revoked });
      onChanged();
    } catch (failure) {
      toast.show({ tone: "error", title: errorMessage(failure) });
    } finally {
      setBusyId(null);
    }
  }

  const columns: readonly Column<SignupInvite>[] = [
    { key: "email", header: t.email, cell: (row) => row.email },
    { key: "note", header: t.note, cell: (row) => row.note ?? "—", hideOnMobile: true },
    {
      key: "status",
      header: t.status,
      cell: (row) =>
        row.revokedAt ? (
          <Badge tone="neutral">{t.statusRevoked}</Badge>
        ) : row.accountCreated ? (
          <Badge tone="success">{t.statusCreated}</Badge>
        ) : (
          <Badge tone="info">{t.statusPending}</Badge>
        ),
    },
    {
      key: "createdAt",
      header: t.invitedAt,
      cell: (row) => formatDateTime(row.createdAt),
      hideOnMobile: true,
    },
    {
      key: "actions",
      header: t.actions,
      align: "end",
      cell: (row) =>
        row.revokedAt ? null : (
          <Button
            variant="ghost"
            size="sm"
            loading={busyId === row.id}
            aria-label={t.revokeFor(row.email)}
            onClick={() => void revoke(row)}
          >
            {t.revoke}
          </Button>
        ),
    },
  ];

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-title-sm font-bold">{t.listTitle}</h2>
      <Table
        caption={{ text: t.listTitle }}
        rowKey={(row) => row.id}
        rows={invites}
        columns={columns}
        empty={<EmptyState title={t.empty} />}
      />
    </section>
  );
}
