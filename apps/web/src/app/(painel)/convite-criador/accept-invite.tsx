"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { handleSchema } from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import { Alert, Card, LoadingRegion, Skeleton } from "@/components/ds/display";
import { FormField, Input } from "@/components/ds/form";
import { TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { applyApiError, useTokenFromHash } from "@/lib/forms";
import { loginUrl } from "@/lib/navigation";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.creatorInvite;
/** Guarda o token enquanto a pessoa entra na conta (só nesta aba; some ao fechar). */
const STORAGE_KEY = "pc_creator_invite";
const formSchema = z.object({ desiredHandle: handleSchema });

function useInviteToken(): string | null | undefined {
  const fromHash = useTokenFromHash();
  useEffect(() => {
    if (fromHash) window.sessionStorage.setItem(STORAGE_KEY, fromHash);
  }, [fromHash]);
  // undefined: ainda lendo o endereço (só no navegador, depois do primeiro efeito).
  if (fromHash === undefined) return undefined;
  return fromHash ?? window.sessionStorage.getItem(STORAGE_KEY);
}

export function AcceptInviteView() {
  const { state } = useAuth();
  const token = useInviteToken();
  const [accepted, setAccepted] = useState<string | null>(null);

  let body;
  if (token === undefined || state.status === "loading") {
    body = (
      <LoadingRegion>
        <Skeleton className="h-32 w-full rounded-lg" />
      </LoadingRegion>
    );
  } else if (accepted) {
    body = (
      <Card padding="lg" className="flex flex-col items-start gap-4">
        <Alert kind="success">{t.accepted(accepted)}</Alert>
        <ButtonLink href="/criador">{MESSAGES.becomeCreator.openPanel}</ButtonLink>
      </Card>
    );
  } else if (!token) {
    body = <Alert kind="error">{t.missing}</Alert>;
  } else if (state.status === "anonymous") {
    body = (
      <Card padding="lg" className="flex flex-col items-start gap-4">
        <p>{t.loginFirst}</p>
        <ButtonLink href={loginUrl("/convite-criador")}>{t.login}</ButtonLink>
      </Card>
    );
  } else if (!state.user.emailVerified) {
    body = (
      <Alert kind="warning">
        {MESSAGES.becomeCreator.verifyFirst}{" "}
        <TextLink href="/conta">{MESSAGES.becomeCreator.goToAccount}</TextLink>
      </Alert>
    );
  } else {
    body = (
      <InviteForm
        token={token}
        onAccepted={(handle) => {
          window.sessionStorage.removeItem(STORAGE_KEY);
          setAccepted(handle);
        }}
      />
    );
  }

  return (
    <div className="flex w-full max-w-xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-title-md font-bold">{t.title}</h1>
        <p className="text-text-muted">{t.lead}</p>
      </div>
      {body}
    </div>
  );
}

function InviteForm({
  token,
  onAccepted,
}: {
  token: string;
  onAccepted: (handle: string) => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(formSchema), defaultValues: { desiredHandle: "" } });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await api<{ handle: string }>("/me/creator/invite/accept", {
        body: { token, desiredHandle: values.desiredHandle },
      });
      onAccepted(result.handle);
    } catch (error) {
      setFormError(applyApiError(error, setError, ["desiredHandle"]));
    }
  });

  return (
    <Card padding="lg">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {formError ? <Alert kind="error">{formError}</Alert> : null}
        <FormField
          id="inv-handle"
          label={MESSAGES.becomeCreator.handle}
          hint={MESSAGES.becomeCreator.handleHint}
          error={errors.desiredHandle?.message}
          required
        >
          {(control) => (
            <Input
              {...control}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              {...register("desiredHandle")}
            />
          )}
        </FormField>
        <div>
          <Button type="submit" loading={isSubmitting}>
            {t.submit}
          </Button>
        </div>
      </form>
    </Card>
  );
}
