"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { emailOnlyRequestSchema } from "@pc/contracts";
import { Alert, Button, Field } from "@/components/ui";
import { api } from "@/lib/api";
import { applyApiError } from "@/lib/forms";

/**
 * Formulário de um campo de e-mail para pedidos anônimos (novo link de confirmação,
 * redefinição de senha). A API responde sempre igual, exista a conta ou não.
 */
export function EmailRequestForm(props: {
  path: "/auth/resend-verification" | "/auth/password/forgot";
  label: string;
  submitLabel: string;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(emailOnlyRequestSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      setDone((await api<{ message: string }>(props.path, { body: values })).message);
    } catch (error) {
      setFormError(applyApiError(error, setError, ["email"]));
    }
  });

  if (done) return <Alert kind="success">{done}</Alert>;
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? <Alert kind="error">{formError}</Alert> : null}
      <Field
        id="email"
        label={props.label}
        type="email"
        autoComplete="email"
        error={errors.email?.message}
        {...register("email")}
      />
      <Button type="submit" disabled={isSubmitting}>
        {props.submitLabel}
      </Button>
    </form>
  );
}
