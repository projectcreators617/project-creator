"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Card, LoadingRegion, Skeleton } from "@/components/ds/display";
import { Alert, Button } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { useAuth, type CurrentUser } from "@/lib/auth-context";
import { MESSAGES } from "@/messages/pt-BR";
import { ChangeEmailSection, ChangePasswordSection, ProfileCorrectionSection } from "./credentials";
import { SessionsSection } from "./sessions";
import { TwoFactorSection } from "./two-factor";

const t = MESSAGES.account;

export function AccountView() {
  const router = useRouter();
  const { state } = useAuth();

  useEffect(() => {
    // A proteção de verdade está na API (401 sem sessão); aqui só leva quem saiu ao login.
    if (state.status === "anonymous") router.replace("/entrar");
  }, [state.status, router]);

  if (state.status !== "authenticated") {
    return (
      <LoadingRegion className="flex max-w-3xl flex-col gap-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full rounded-lg" />
        <Skeleton className="h-40 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  return (
    <div className="flex w-full max-w-3xl flex-col gap-6">
      <h1 className="font-display text-title-md font-bold">{t.title}</h1>
      <ProfileSection user={state.user} />
      <ProfileCorrectionSection displayName={state.user.displayName} />
      <ChangePasswordSection />
      <ChangeEmailSection />
      <TwoFactorSection user={state.user} />
      <SessionsSection />
    </div>
  );
}

function ProfileSection({ user }: { user: CurrentUser }) {
  const router = useRouter();
  const { clear } = useAuth();
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function resend() {
    setPending(true);
    try {
      const result = await api<{ message: string }>("/auth/resend-verification", {
        body: { email: user.email },
      });
      setMessage({ kind: "success", text: result.message });
    } catch (error) {
      setMessage({ kind: "error", text: errorMessage(error) });
    } finally {
      setPending(false);
    }
  }

  async function logout() {
    setPending(true);
    try {
      await api("/auth/logout", { method: "POST" });
      clear();
      router.push("/");
    } catch (error) {
      setMessage({ kind: "error", text: errorMessage(error) });
      setPending(false);
    }
  }

  return (
    <Card padding="lg" className="flex flex-col gap-4">
      {user.twoFactorSetupRequired ? <Alert kind="info">{t.adminTwoFactorNotice}</Alert> : null}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt className="font-medium text-text-muted">{t.name}</dt>
        <dd>{user.displayName}</dd>
        <dt className="font-medium text-text-muted">{t.email}</dt>
        <dd>
          {user.email}{" "}
          <span className="text-sm text-text-muted">
            ({user.emailVerified ? t.emailVerified : t.emailNotVerified})
          </span>
        </dd>
      </dl>
      {!user.emailVerified ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm">{t.unverifiedNotice}</p>
          <Button variant="secondary" onClick={() => void resend()} disabled={pending}>
            {t.resendVerification}
          </Button>
        </div>
      ) : null}
      {message ? <Alert kind={message.kind}>{message.text}</Alert> : null}
      <div>
        <Button variant="secondary" onClick={() => void logout()} disabled={pending}>
          {t.logout}
        </Button>
      </div>
    </Card>
  );
}
