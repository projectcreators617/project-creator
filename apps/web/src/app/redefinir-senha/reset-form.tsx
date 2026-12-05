"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { newPasswordSchema } from "@pc/contracts";
import { Alert, Button, Field, TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { applyApiError, useTokenFromHash } from "@/lib/forms";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.resetPassword;

const formSchema = z
  .object({ password: newPasswordSchema, confirm: z.string() })
  .refine((values) => values.password === values.confirm, {
    path: ["confirm"],
    message: t.mismatch,
  });

export function ResetPasswordForm() {
  const token = useTokenFromHash();
  const { clear } = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(formSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await api<{ message: string }>("/auth/password/reset", {
        body: { token, password: values.password },
      });
      // A API encerrou todas as sessões, inclusive a deste navegador.
      clear();
      setDone(result.message);
    } catch (error) {
      setFormError(applyApiError(error, setError, ["password"]));
    }
  });

  if (token === undefined) return <p>{MESSAGES.common.loading}</p>;
  if (token === null) {
    return (
      <div className="flex flex-col gap-4">
        <Alert kind="error">{t.missingToken}</Alert>
        <TextLink href="/esqueci-a-senha">{t.requestNew}</TextLink>
      </div>
    );
  }
  if (done) {
    return (
      <div className="flex flex-col gap-4">
        <Alert kind="success">{done}</Alert>
        <p>{t.afterReset}</p>
        <TextLink href="/entrar">{MESSAGES.nav.login}</TextLink>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? (
        <div className="flex flex-col gap-2">
          <Alert kind="error">{formError}</Alert>
          <TextLink href="/esqueci-a-senha">{t.requestNew}</TextLink>
        </div>
      ) : null}
      <Field
        id="password"
        label={t.password}
        type="password"
        autoComplete="new-password"
        hint={MESSAGES.register.passwordHint}
        error={errors.password?.message}
        {...register("password")}
      />
      <Field
        id="confirm"
        label={t.confirm}
        type="password"
        autoComplete="new-password"
        error={errors.confirm?.message}
        {...register("confirm")}
      />
      <Button type="submit" disabled={isSubmitting}>
        {t.submit}
      </Button>
    </form>
  );
}
