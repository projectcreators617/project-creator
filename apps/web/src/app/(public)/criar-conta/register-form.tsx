"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { registerRequestSchema } from "@pc/contracts";
import { Alert, Button, Checkbox, Field, TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { applyApiError } from "@/lib/forms";
import { MESSAGES } from "@/messages/pt-BR";

const FIELDS = [
  "displayName",
  "email",
  "password",
  "birthDate",
  "acceptTerms",
  "declareAdult",
] as const;
const t = MESSAGES.register;

export function RegisterForm() {
  const [formError, setFormError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(registerRequestSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const result = await api<{ message: string }>("/auth/register", { body: values });
      setDoneMessage(result.message);
    } catch (error) {
      setFormError(applyApiError(error, setError, FIELDS));
    }
  });

  if (doneMessage) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="font-display text-title-sm font-bold">{t.doneTitle}</h2>
        <Alert kind="success">{doneMessage}</Alert>
        <TextLink href="/entrar">{MESSAGES.nav.login}</TextLink>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? <Alert kind="error">{formError}</Alert> : null}
      <Field
        id="displayName"
        label={t.displayName}
        autoComplete="name"
        error={errors.displayName?.message}
        {...register("displayName")}
      />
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
        autoComplete="new-password"
        hint={t.passwordHint}
        error={errors.password?.message}
        {...register("password")}
      />
      <Field
        id="birthDate"
        label={t.birthDate}
        type="date"
        autoComplete="bday"
        error={errors.birthDate?.message}
        {...register("birthDate")}
      />
      <Checkbox
        id="acceptTerms"
        label={
          <>
            {t.acceptTermsBefore}
            <TextLink href="/termos">{MESSAGES.nav.terms}</TextLink>
            {t.acceptTermsAnd}
            <TextLink href="/privacidade">{MESSAGES.nav.privacy}</TextLink>.
          </>
        }
        error={errors.acceptTerms?.message}
        {...register("acceptTerms")}
      />
      <Checkbox
        id="declareAdult"
        label={t.declareAdult}
        error={errors.declareAdult?.message}
        {...register("declareAdult")}
      />
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? t.submitting : t.submit}
      </Button>
      <p className="text-sm">
        {t.haveAccount} <TextLink href="/entrar">{MESSAGES.nav.login}</TextLink>
      </p>
    </form>
  );
}
