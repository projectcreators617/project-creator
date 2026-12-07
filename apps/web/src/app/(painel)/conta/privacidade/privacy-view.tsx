"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { DataExportFile, DataExportList, DataExportStatus } from "@pc/contracts";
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
import { SignedIn } from "@/components/signed-in";
import { Field } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { useAuth, type CurrentUser } from "@/lib/auth-context";
import { formatDateTime } from "@/lib/format";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.privacy;

const STATUS_TONE: Record<DataExportStatus, BadgeTone> = {
  PENDING: "info",
  READY: "success",
  FAILED: "error",
  EXPIRED: "neutral",
};

const loadExports = () => api<DataExportList>("/me/data-exports");

export function PrivacyView() {
  return (
    <SignedIn>
      {(user) => (
        <div className="flex w-full max-w-3xl flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-title-md font-bold">{t.title}</h1>
            <p className="text-text-muted">{t.lead}</p>
          </div>
          <DataExportSection />
          <DeleteAccountSection user={user} />
        </div>
      )}
    </SignedIn>
  );
}

function DataExportSection() {
  const { data, failed, reload } = useLoader(loadExports);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  async function request() {
    setPending(true);
    setMessage(null);
    try {
      await api<DataExportList>("/me/data-exports", { method: "POST" });
      setMessage({ kind: "success", text: t.requested });
      reload();
    } catch (error) {
      setMessage({ kind: "error", text: errorMessage(error) });
    } finally {
      setPending(false);
    }
  }

  async function download(id: string, file: DataExportFile) {
    setMessage(null);
    try {
      const { url } = await api<{ url: string }>(`/me/data-exports/${id}/download?file=${file}`);
      window.location.assign(url);
    } catch (error) {
      setMessage({ kind: "error", text: errorMessage(error) });
    }
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 className="font-display text-base font-bold">{t.exportTitle}</h2>
        <p className="text-sm text-text-muted">{t.exportLead}</p>
      </div>
      {message ? <Alert kind={message.kind}>{message.text}</Alert> : null}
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
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <Button
              className="self-start"
              onClick={request}
              loading={pending}
              disabled={data.nextRequestAt !== null}
            >
              {t.request}
            </Button>
            {data.nextRequestAt ? (
              <p className="text-sm text-text-muted">
                {t.nextAt(formatDateTime(data.nextRequestAt))}
              </p>
            ) : null}
          </div>
          <h3 className="font-display text-sm font-bold">{t.historyTitle}</h3>
          {data.exports.length === 0 ? (
            <EmptyState title={t.empty} />
          ) : (
            <ul className="flex flex-col gap-3">
              {data.exports.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-col gap-2 rounded-md border border-border p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm">{t.requestedAt(formatDateTime(item.createdAt))}</span>
                    <Badge tone={STATUS_TONE[item.status]}>{t.status[item.status]}</Badge>
                  </div>
                  {item.status === "READY" && item.expiresAt ? (
                    <>
                      <p className="text-sm text-text-muted">
                        {t.availableUntil(formatDateTime(item.expiresAt))}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" onClick={() => download(item.id, "json")}>
                          {t.downloadJson}
                        </Button>
                        <Button variant="secondary" onClick={() => download(item.id, "text")}>
                          {t.downloadText}
                        </Button>
                      </div>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}

function DeleteAccountSection({ user }: { user: CurrentUser }) {
  const router = useRouter();
  const { clear } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const code = String(form.get("code") ?? "").trim();
    setPending(true);
    setError(null);
    setFieldErrors({});
    try {
      await api("/me/account/delete", {
        method: "POST",
        body: {
          currentPassword: String(form.get("currentPassword") ?? ""),
          confirmation: String(form.get("confirmation") ?? ""),
          ...(code ? { code } : {}),
        },
      });
      clear();
      router.push("/");
    } catch (caught) {
      if (caught instanceof ApiError && Object.keys(caught.fieldErrors).length > 0) {
        setFieldErrors(caught.fieldErrors);
      } else {
        setError(errorMessage(caught));
      }
      setPending(false);
    }
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 className="font-display text-base font-bold">{t.deleteTitle}</h2>
        <p className="text-sm text-text-muted">{t.deleteLead}</p>
        <ul className="list-disc pl-5 text-sm">
          {t.deleteConsequences.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
      {error ? <Alert kind="error">{error}</Alert> : null}
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <Field
          id="delete-password"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          label={t.currentPassword}
          error={fieldErrors.currentPassword}
          required
        />
        {user.twoFactorEnabled ? (
          <Field
            id="delete-code"
            name="code"
            autoComplete="one-time-code"
            label={t.code}
            hint={t.codeHint}
            error={fieldErrors.code}
            required
          />
        ) : null}
        <Field
          id="delete-confirmation"
          name="confirmation"
          autoComplete="off"
          label={t.confirmation}
          error={fieldErrors.confirmation}
          required
        />
        <Button type="submit" variant="danger" className="self-start" loading={pending}>
          {t.deleteSubmit}
        </Button>
      </form>
    </Card>
  );
}
