"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { createInviteRequestSchema } from "@pc/contracts";
import { AdminOnly, useAdminPermission } from "@/components/admin-only";
import { Button } from "@/components/ds/button";
import { Alert, Card } from "@/components/ds/display";
import { FormField, Input } from "@/components/ds/form";
import { api } from "@/lib/api";
import { applyApiError } from "@/lib/forms";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.admin.invites;

export function InviteForm() {
  return (
    <AdminOnly>
      <div className="flex w-full max-w-xl flex-col gap-6">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-title-md font-bold">{t.title}</h1>
          <p className="text-text-muted">{t.lead}</p>
        </div>
        <Form />
      </div>
    </AdminOnly>
  );
}

function Form() {
  const canInvite = useAdminPermission("creators.review");
  if (!canInvite) return <Alert kind="info">{MESSAGES.admin.moderatorOnly}</Alert>;
  return <InviteFields />;
}

function InviteFields() {
  const [result, setResult] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(createInviteRequestSchema), defaultValues: { email: "" } });

  const onSubmit = handleSubmit(async (values) => {
    setResult(null);
    try {
      await api("/admin/creator-invites", { body: values });
      reset();
      setResult({ kind: "success", text: t.sent });
    } catch (error) {
      const message = applyApiError(error, setError, ["email"]);
      if (message) setResult({ kind: "error", text: message });
    }
  });

  return (
    <Card padding="lg">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {result ? <Alert kind={result.kind}>{result.text}</Alert> : null}
        <FormField id="adm-invite-email" label={t.email} error={errors.email?.message} required>
          {(control) => (
            <Input {...control} type="email" autoComplete="off" {...register("email")} />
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
