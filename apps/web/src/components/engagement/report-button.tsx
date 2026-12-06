"use client";

/**
 * Denunciar perfil ou post (§15.3). Aberto a visitantes; ao enviar, mostra o protocolo.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import {
  createReportRequestSchema,
  reportCategorySchema,
  type CreateReportRequest,
  type CreateReportResponse,
} from "@pc/contracts";
import { Button } from "@/components/ds/button";
import { Modal } from "@/components/ds/dialog";
import { Alert } from "@/components/ds/display";
import { FormField, RadioGroup, Textarea } from "@/components/ds/form";
import { IconFlag } from "@/components/ds/icons";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { applyApiError } from "@/lib/forms";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.engagement.reports;

const formSchema = createReportRequestSchema.pick({ description: true }).extend({
  category: reportCategorySchema
    .optional()
    .refine((value) => value !== undefined, t.chooseCategory),
});
type ReportForm = z.input<typeof formSchema>;

export function ReportButton({
  target,
  label,
}: {
  target: CreateReportRequest["target"];
  /** Texto do botão (ex.: "Denunciar perfil"). */
  label: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        <IconFlag size={18} />
        {label}
      </Button>
      {open ? <ReportDialog target={target} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function ReportDialog({
  target,
  onClose,
}: {
  target: CreateReportRequest["target"];
  onClose: () => void;
}) {
  const { state } = useAuth();
  const [result, setResult] = useState<CreateReportResponse | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ReportForm>({
    resolver: zodResolver(formSchema),
    defaultValues: { description: "" },
  });

  async function submit(values: ReportForm) {
    setFormError(null);
    try {
      setResult(
        await api<CreateReportResponse>("/reports", {
          body: { target, category: values.category, description: values.description },
        }),
      );
    } catch (error) {
      setFormError(applyApiError(error, setError, ["category", "description"]));
    }
  }

  if (result) {
    return (
      <Modal
        open
        onClose={onClose}
        title={t.sentTitle}
        footer={<Button onClick={onClose}>{MESSAGES.ds.close}</Button>}
      >
        <div className="flex flex-col gap-3">
          <p>{t.sentBody}</p>
          <p className="rounded-md border border-border bg-surface-muted px-3 py-2 text-lg font-bold tabular-nums">
            {result.protocol}
          </p>
          <p className="text-text-muted">
            {state.status === "authenticated" ? t.sentFollowSignedIn : t.sentFollowVisitor}
          </p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={target.type === "PROFILE" ? t.titleProfile : t.titlePost}
      description={t.lead}
      busy={isSubmitting}
      closeOnBackdrop={false}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            {MESSAGES.common.cancel}
          </Button>
          <Button type="submit" form="report-form" loading={isSubmitting}>
            {t.submit}
          </Button>
        </>
      }
    >
      <form
        id="report-form"
        noValidate
        onSubmit={(event) => void handleSubmit(submit)(event)}
        className="flex flex-col gap-5"
      >
        {formError ? <Alert kind="error">{formError}</Alert> : null}
        <Controller
          control={control}
          name="category"
          render={({ field }) => (
            <RadioGroup
              name="report-category"
              legend={t.category}
              value={field.value ?? ""}
              onChange={(value) => field.onChange(value)}
              error={errors.category?.message}
              options={reportCategorySchema.options.map((value) => ({
                value,
                label: t.categories[value].label,
                hint: t.categories[value].hint,
              }))}
            />
          )}
        />
        <FormField
          id="report-description"
          label={t.description}
          hint={t.descriptionHint}
          error={errors.description?.message}
        >
          {(controlProps) => (
            <Textarea {...controlProps} rows={5} maxLength={2000} {...register("description")} />
          )}
        </FormField>
      </form>
    </Modal>
  );
}
