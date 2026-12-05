"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { ActiveSession } from "@pc/contracts";
import { Alert, Button } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { MESSAGES } from "@/messages/pt-BR";
import { Section } from "./section";

const t = MESSAGES.account;

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

export function SessionsSection() {
  const router = useRouter();
  const { clear } = useAuth();
  const [sessions, setSessions] = useState<ActiveSession[] | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setSessions((await api<{ sessions: ActiveSession[] }>("/auth/sessions")).sessions);
    } catch (error) {
      setMessage({ kind: "error", text: errorMessage(error) });
    }
  }, []);

  useEffect(() => {
    let active = true;
    api<{ sessions: ActiveSession[] }>("/auth/sessions").then(
      (result) => {
        if (active) setSessions(result.sessions);
      },
      (error: unknown) => {
        if (active) setMessage({ kind: "error", text: errorMessage(error) });
      },
    );
    return () => {
      active = false;
    };
  }, []);

  async function run(action: () => Promise<string>) {
    setPending(true);
    setMessage(null);
    try {
      setMessage({ kind: "success", text: await action() });
      setConfirming(null);
      await load();
    } catch (error) {
      setMessage({ kind: "error", text: errorMessage(error) });
    } finally {
      setPending(false);
    }
  }

  async function revoke(session: ActiveSession) {
    if (session.current) {
      // Encerrar a sessão deste navegador é o mesmo que sair.
      setPending(true);
      try {
        await api(`/auth/sessions/${session.id}`, { method: "DELETE" });
        clear();
        router.push("/entrar");
      } catch (error) {
        setMessage({ kind: "error", text: errorMessage(error) });
        setPending(false);
      }
      return;
    }
    await run(async () => {
      await api(`/auth/sessions/${session.id}`, { method: "DELETE" });
      return t.sessionRevoked;
    });
  }

  const others = sessions?.filter((session) => !session.current) ?? [];

  return (
    <Section title={t.sessions}>
      <p className="text-sm text-neutral-700">{t.sessionsLead}</p>
      {message ? <Alert kind={message.kind}>{message.text}</Alert> : null}
      {sessions === null ? (
        <p>{MESSAGES.common.loading}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {sessions.map((session) => (
            <li
              key={session.id}
              className="flex flex-col gap-2 rounded-md border border-neutral-300 p-3"
            >
              <p className="font-medium">
                {session.device ?? t.sessionUnknownDevice}
                {session.current ? (
                  <span className="ml-2 text-sm font-normal text-green-800">
                    ({t.sessionCurrent})
                  </span>
                ) : null}
              </p>
              <p className="text-sm text-neutral-700">
                {t.sessionStarted} {dateTime.format(new Date(session.createdAt))} ·{" "}
                {t.sessionLastSeen} {dateTime.format(new Date(session.lastSeenAt))}
              </p>
              {confirming === session.id ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm">{t.sessionRevokeConfirm}</span>
                  <Button variant="danger" onClick={() => void revoke(session)} disabled={pending}>
                    {t.confirm}
                  </Button>
                  <Button variant="secondary" onClick={() => setConfirming(null)}>
                    {MESSAGES.common.cancel}
                  </Button>
                </div>
              ) : (
                <div>
                  <Button variant="secondary" onClick={() => setConfirming(session.id)}>
                    {t.sessionRevoke}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 ? (
        confirming === "others" ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm">{t.revokeOthersConfirm}</span>
            <Button
              variant="danger"
              disabled={pending}
              onClick={() =>
                void run(
                  async () =>
                    (
                      await api<{ message: string }>("/auth/sessions/revoke-others", {
                        method: "POST",
                      })
                    ).message,
                )
              }
            >
              {t.confirm}
            </Button>
            <Button variant="secondary" onClick={() => setConfirming(null)}>
              {MESSAGES.common.cancel}
            </Button>
          </div>
        ) : (
          <div>
            <Button variant="secondary" onClick={() => setConfirming("others")}>
              {t.revokeOthers}
            </Button>
          </div>
        )
      ) : null}
    </Section>
  );
}
