"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { z } from "zod";
import {
  centsToInput,
  formatBRL,
  parseBRLInput,
  PLAN_BENEFITS_MAX,
  PLAN_MESSAGES,
  planInputSchema,
  type OwnPlan,
  type OwnPlansResponse,
  type PlanInput,
  type PlanLimits,
} from "@pc/contracts";
import { Button, ButtonLink } from "@/components/ds/button";
import { Alert, Card, ErrorState, LoadingRegion, Skeleton } from "@/components/ds/display";
import { FieldError, FieldHint, FormField, Input, Textarea } from "@/components/ds/form";
import { useToast } from "@/components/ds/toast";
import { CreatorOnly } from "@/components/creator-only";
import { api, ApiError, errorMessage } from "@/lib/api";
import { useLoader } from "@/lib/use-loader";
import { MESSAGES } from "@/messages/pt-BR";

const t = MESSAGES.plans.editor;

/** No formulário, o preço é texto em reais ("19,90"); vira centavos só ao enviar. */
const formSchema = z.object({
  name: planInputSchema.shape.name,
  description: z.string().trim().max(500, PLAN_MESSAGES.descriptionTooLong),
  price: z.string().refine((value) => parseBRLInput(value) !== null, PLAN_MESSAGES.priceInvalid),
  benefits: z
    .array(
      z.object({
        text: z
          .string()
          .trim()
          .min(1, PLAN_MESSAGES.benefitEmpty)
          .max(120, PLAN_MESSAGES.benefitTooLong),
      }),
    )
    .max(PLAN_BENEFITS_MAX, PLAN_MESSAGES.tooManyBenefits),
});
type PlanForm = z.infer<typeof formSchema>;

function toInput(values: PlanForm): PlanInput {
  return {
    name: values.name,
    description: values.description.trim() || null,
    benefits: values.benefits.map((benefit) => benefit.text.trim()),
    // O schema do formulário garante que o texto é um valor válido.
    priceCents: parseBRLInput(values.price) ?? 0,
  };
}

/** Moldura das telas de novo plano e de edição. */
export function PlanEditorPage({ planId }: { planId: string | null }) {
  return (
    <CreatorOnly>
      {() => (
        <div className="flex w-full max-w-2xl flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-title-md font-bold">
              {planId ? t.editTitle : t.newTitle}
            </h1>
            <div>
              <ButtonLink href="/criador/planos" variant="ghost" size="sm">
                {t.back}
              </ButtonLink>
            </div>
          </div>
          <PlanLoader planId={planId} />
        </div>
      )}
    </CreatorOnly>
  );
}

function PlanLoader({ planId }: { planId: string | null }) {
  const fetcher = useCallback(() => api<OwnPlansResponse>("/me/plans"), []);
  const { data, failed, reload } = useLoader(fetcher);
  if (failed) {
    return (
      <ErrorState
        title={MESSAGES.plans.loadError}
        action={
          <Button variant="secondary" onClick={reload}>
            {MESSAGES.common.retry}
          </Button>
        }
      />
    );
  }
  if (!data) {
    return (
      <LoadingRegion>
        <Skeleton className="h-96 w-full rounded-lg" />
      </LoadingRegion>
    );
  }
  const plan = planId ? (data.plans.find((item) => item.id === planId) ?? null) : null;
  if (planId && !plan) return <ErrorState title={t.notFound} />;
  return <PlanEditor key={plan?.id ?? "new"} initial={plan} limits={data.limits} />;
}

function PlanEditor({ initial, limits }: { initial: OwnPlan | null; limits: PlanLimits }) {
  const router = useRouter();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  // Uma chave por plano novo: reenviar (duplo clique, rede lenta) não cria dois planos.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PlanForm>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: initial?.name ?? "",
      description: initial?.description ?? "",
      price: initial ? centsToInput(initial.price.amountCents) : "",
      benefits: (initial?.benefits ?? [""]).map((text) => ({ text })),
    },
  });
  const benefits = useFieldArray({ control, name: "benefits" });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const body = toInput(values);
    try {
      if (initial) {
        await api<OwnPlan>(`/me/plans/${initial.id}`, { method: "PUT", body });
      } else {
        await api<OwnPlan>("/me/plans", { body, idempotencyKey });
      }
      toast.show({ tone: "success", title: initial ? t.saved : t.created });
      router.push("/criador/planos");
    } catch (error) {
      // O preço chega à API em centavos; o erro volta para o campo em reais.
      if (error instanceof ApiError && Object.keys(error.fieldErrors).length > 0) {
        const fields = error.fieldErrors;
        if (fields["priceCents"])
          setError("price", { type: "server", message: fields["priceCents"] });
        if (fields["name"]) setError("name", { type: "server", message: fields["name"] });
        if (fields["description"]) {
          setError("description", { type: "server", message: fields["description"] });
        }
        const other = Object.entries(fields).find(
          ([field]) => !["priceCents", "name", "description"].includes(field),
        );
        if (other) setFormError(other[1]);
        return;
      }
      setFormError(errorMessage(error));
    }
  });

  const benefitsError = errors.benefits?.message ?? errors.benefits?.root?.message;
  return (
    <Card padding="lg">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {formError ? <Alert kind="error">{formError}</Alert> : null}
        <FormField
          id="plan-name"
          label={t.name}
          hint={t.nameHint}
          error={errors.name?.message}
          required
        >
          {(controlProps) => <Input {...controlProps} autoComplete="off" {...register("name")} />}
        </FormField>
        <FormField
          id="plan-price"
          label={t.price}
          hint={t.priceHint(formatBRL(limits.priceMinCents), formatBRL(limits.priceMaxCents))}
          error={errors.price?.message}
          required
        >
          {(controlProps) => (
            <Input
              {...controlProps}
              inputMode="decimal"
              autoComplete="off"
              placeholder="19,90"
              className="max-w-48"
              {...register("price")}
            />
          )}
        </FormField>
        {initial ? <Alert kind="info">{t.priceChangeNote}</Alert> : null}
        <FormField
          id="plan-description"
          label={t.description}
          optionalLabel={t.optional}
          error={errors.description?.message}
        >
          {(controlProps) => <Textarea {...controlProps} rows={3} {...register("description")} />}
        </FormField>
        <fieldset
          className="flex flex-col gap-3"
          aria-describedby={`plan-benefits-hint${benefitsError ? " plan-benefits-error" : ""}`}
        >
          <legend className="text-sm font-semibold text-text">{t.benefits}</legend>
          <FieldHint id="plan-benefits-hint">{t.benefitsHint}</FieldHint>
          {benefitsError ? <FieldError id="plan-benefits-error">{benefitsError}</FieldError> : null}
          {benefits.fields.map((field, index) => (
            <div key={field.id} className="flex items-start gap-2">
              <FormField
                id={`plan-benefit-${index}`}
                label={t.benefit(index + 1)}
                error={errors.benefits?.[index]?.text?.message}
                className="flex-1"
              >
                {(controlProps) => (
                  <Input {...controlProps} {...register(`benefits.${index}.text`)} />
                )}
              </FormField>
              <Button
                variant="ghost"
                size="sm"
                className="mt-7"
                onClick={() => benefits.remove(index)}
              >
                {t.removeBenefit(index + 1)}
              </Button>
            </div>
          ))}
          {benefits.fields.length < PLAN_BENEFITS_MAX ? (
            <div>
              <Button variant="secondary" size="sm" onClick={() => benefits.append({ text: "" })}>
                {t.addBenefit}
              </Button>
            </div>
          ) : null}
        </fieldset>
        <div>
          <Button type="submit" loading={isSubmitting}>
            {t.save}
          </Button>
        </div>
      </form>
    </Card>
  );
}
