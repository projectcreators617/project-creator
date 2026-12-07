"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { changeEmailRequestSchema, changePasswordRequestSchema } from "@pc/contracts";
import { Alert, Button, Field } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { applyApiError } from "@/lib/forms";
import { MESSAGES } from "@/messages/pt-BR";
import { Section } from "./section";

const t = MESSAGES.account;

export function ChangePasswordSection() {
  const [result, setResult] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(changePasswordRequestSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setResult(null);
    try {
      const response = await api<{ message: string }>("/auth/password/change", { body: values });
      reset();
      setResult({ kind: "success", text: response.message });
    } catch (error) {
      const message = applyApiError(error, setError, ["currentPassword", "newPassword"]);
      if (message) setResult({ kind: "error", text: message });
    }
  });

  return (
    <Section title={t.changePassword}>
      <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
        {result ? <Alert kind={result.kind}>{result.text}</Alert> : null}
        <Field
          id="cp-current"
          label={t.currentPassword}
          type="password"
          autoComplete="current-password"
          error={errors.currentPassword?.message}
          {...register("currentPassword")}
        />
        <Field
          id="cp-new"
          label={t.newPassword}
          type="password"
          autoComplete="new-password"
          hint={MESSAGES.register.passwordHint}
          error={errors.newPassword?.message}
          {...register("newPassword")}
        />
        <div>
          <Button type="submit" disabled={isSubmitting}>
            {t.changePasswordSubmit}
          </Button>
        </div>
      </form>
    </Section>
  );
}

export function ChangeEmailSection() {
  const [result, setResult] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(changeEmailRequestSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setResult(null);
    try {
      const response = await api<{ message: string }>("/auth/email/change", { body: values });
      reset();
      setResult({ kind: "success", text: response.message });
    } catch (error) {
      const message = applyApiError(error, setError, ["newEmail", "currentPassword"]);
      if (message) setResult({ kind: "error", text: message });
    }
  });

  return (
    <Section title={t.changeEmail}>
      <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
        {result ? <Alert kind={result.kind}>{result.text}</Alert> : null}
        <Field
          id="ce-email"
          label={t.newEmail}
          type="email"
          autoComplete="email"
          error={errors.newEmail?.message}
          {...register("newEmail")}
        />
        <Field
          id="ce-current"
          label={t.currentPassword}
          type="password"
          autoComplete="current-password"
          error={errors.currentPassword?.message}
          {...register("currentPassword")}
        />
        <div>
          <Button type="submit" disabled={isSubmitting}>
            {t.changeEmailSubmit}
          </Button>
        </div>
      </form>
    </Section>
  );
}

/** Correção de nome e data de nascimento (§14). Vazio = não mudar; a API valida tudo. */
export function ProfileCorrectionSection({ displayName }: { displayName: string }) {
  const { refresh } = useAuth();
  const [result, setResult] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<{ displayName: string; birthDate: string; currentPassword: string }>({
    defaultValues: { displayName, birthDate: "", currentPassword: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setResult(null);
    try {
      const response = await api<{ message: string }>("/auth/profile", {
        body: {
          currentPassword: values.currentPassword,
          ...(values.displayName.trim() && values.displayName.trim() !== displayName
            ? { displayName: values.displayName.trim() }
            : {}),
          ...(values.birthDate ? { birthDate: values.birthDate } : {}),
        },
      });
      reset({
        displayName: values.displayName.trim() || displayName,
        birthDate: "",
        currentPassword: "",
      });
      setResult({ kind: "success", text: response.message });
      await refresh();
    } catch (error) {
      const message = applyApiError(error, setError, [
        "displayName",
        "birthDate",
        "currentPassword",
      ]);
      if (message) setResult({ kind: "error", text: message });
    }
  });

  return (
    <Section title={t.profileTitle}>
      <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
        <p className="text-sm text-text-muted">{t.profileLead}</p>
        {result ? <Alert kind={result.kind}>{result.text}</Alert> : null}
        <Field
          id="pf-name"
          label={t.profileName}
          autoComplete="name"
          error={errors.displayName?.message}
          {...register("displayName")}
        />
        <Field
          id="pf-birth"
          label={t.profileBirthDate}
          type="date"
          autoComplete="bday"
          error={errors.birthDate?.message}
          {...register("birthDate")}
        />
        <Field
          id="pf-current"
          label={t.currentPassword}
          type="password"
          autoComplete="current-password"
          error={errors.currentPassword?.message}
          {...register("currentPassword")}
        />
        <div>
          <Button type="submit" disabled={isSubmitting}>
            {t.profileSubmit}
          </Button>
        </div>
      </form>
    </Section>
  );
}
