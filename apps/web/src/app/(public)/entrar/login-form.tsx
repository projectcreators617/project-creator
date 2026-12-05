"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  loginRequestSchema,
  secondFactorCodeSchema,
  type LoginResponse,
  type SessionResponse,
} from "@pc/contracts";
import { Alert, Button, Field, TextLink } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { applyApiError } from "@/lib/forms";
import { safeNextPath } from "@/lib/navigation";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.login;
const codeFormSchema = z.object({ code: secondFactorCodeSchema });

export function LoginForm() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  function finish(session: SessionResponse) {
    setSession(session);
    router.push(safeNextPath(new URLSearchParams(window.location.search).get("next")));
  }

  if (challengeToken) {
    return (
      <SecondFactorStep
        challengeToken={challengeToken}
        onSuccess={finish}
        onExpired={() => {
          setChallengeToken(null);
          setFormError(t.twoFactorExpired);
        }}
      />
    );
  }
  return (
    <PasswordStep
      formError={formError}
      setFormError={setFormError}
      onSession={finish}
      onChallenge={setChallengeToken}
    />
  );
}

function PasswordStep(props: {
  formError: string | null;
  setFormError: (message: string | null) => void;
  onSession: (session: SessionResponse) => void;
  onChallenge: (token: string) => void;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(loginRequestSchema) });

  const onSubmit = handleSubmit(async (values) => {
    props.setFormError(null);
    try {
      const result = await api<LoginResponse>("/auth/login", { body: values });
      if ("twoFactorRequired" in result) props.onChallenge(result.challengeToken);
      else props.onSession(result);
    } catch (error) {
      props.setFormError(applyApiError(error, setError, ["email", "password"]));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {props.formError ? <Alert kind="error">{props.formError}</Alert> : null}
      <Field
        id="email"
        label={t.email}
        type="email"
        autoComplete="email"
        error={errors.email?.message}
        {...register("email")}
      />
      <Field
        id="password"
        label={t.password}
        type="password"
        autoComplete="current-password"
        error={errors.password?.message}
        {...register("password")}
      />
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? t.submitting : t.submit}
      </Button>
      <div className="flex flex-col gap-2 text-sm">
        <TextLink href="/esqueci-a-senha">{t.forgot}</TextLink>
        <p>
          {t.noAccount} <TextLink href="/criar-conta">{MESSAGES.nav.register}</TextLink>
        </p>
      </div>
    </form>
  );
}

function SecondFactorStep(props: {
  challengeToken: string;
  onSuccess: (session: SessionResponse) => void;
  onExpired: () => void;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(codeFormSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const session = await api<SessionResponse>("/auth/login/two-factor", {
        body: { challengeToken: props.challengeToken, code: values.code },
      });
      props.onSuccess(session);
    } catch (error) {
      // Desafio expirado ou inválido: volta para a senha.
      if (error instanceof ApiError && error.status === 401) {
        props.onExpired();
        return;
      }
      setFormError(applyApiError(error, setError, ["code"]));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <h2 className="font-display text-title-sm font-bold">{t.twoFactorTitle}</h2>
      <p className="text-sm text-text-muted">{t.twoFactorLead}</p>
      {formError ? <Alert kind="error">{formError}</Alert> : null}
      <Field
        id="code"
        label={t.twoFactorCode}
        inputMode="text"
        autoComplete="one-time-code"
        autoFocus
        error={errors.code?.message}
        {...register("code")}
      />
      <Button type="submit" disabled={isSubmitting}>
        {t.twoFactorSubmit}
      </Button>
    </form>
  );
}
