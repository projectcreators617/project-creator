/**
 * Planos de assinatura (PRODUCT_SPEC §9.1, D10, D11, D37). Preço sempre em centavos
 * inteiros. Os limites de preço e de planos ativos vêm da configuração, conferidos na API.
 */
import { z } from "zod";
import { effectiveCommissionSchema } from "#src/commission";

export const PLAN_BENEFITS_MAX = 10;

export const PLAN_MESSAGES = {
  nameRequired: "Dê um nome ao plano.",
  nameTooLong: "O nome pode ter no máximo 60 caracteres.",
  descriptionTooLong: "A descrição pode ter no máximo 500 caracteres.",
  benefitEmpty: "Preencha o benefício ou remova a linha.",
  benefitTooLong: "Cada benefício pode ter no máximo 120 caracteres.",
  tooManyBenefits: `Use no máximo ${PLAN_BENEFITS_MAX} benefícios.`,
  priceInvalid: "Informe o preço em reais, por exemplo 19,90.",
  priceOutOfRange: (min: string, max: string) => `O preço precisa ficar entre ${min} e ${max}.`,
  tooManyActive: (max: number) =>
    `Você já tem ${max} planos ativos. Desative um antes de criar ou reativar outro.`,
} as const;

export const planStatusSchema = z.enum(["ACTIVE", "INACTIVE"]);
export type PlanStatus = z.infer<typeof planStatusSchema>;
export const billingIntervalSchema = z.enum(["MONTHLY"]);
export type BillingInterval = z.infer<typeof billingIntervalSchema>;

export const planInputSchema = z.object({
  name: z.string().trim().min(1, PLAN_MESSAGES.nameRequired).max(60, PLAN_MESSAGES.nameTooLong),
  description: z
    .string()
    .trim()
    .max(500, PLAN_MESSAGES.descriptionTooLong)
    .nullable()
    .transform((value) => value || null),
  benefits: z
    .array(
      z.string().trim().min(1, PLAN_MESSAGES.benefitEmpty).max(120, PLAN_MESSAGES.benefitTooLong),
    )
    .max(PLAN_BENEFITS_MAX, PLAN_MESSAGES.tooManyBenefits),
  /** Preço mensal em centavos. Limites (D37) conferidos na API pela configuração. */
  priceCents: z.number().int(PLAN_MESSAGES.priceInvalid).positive(PLAN_MESSAGES.priceInvalid),
});
export type PlanInput = z.infer<typeof planInputSchema>;
export type PlanInputForm = z.input<typeof planInputSchema>;

const priceSchema = z.object({
  id: z.uuid(),
  amountCents: z.number().int(),
  currency: z.literal("BRL"),
  interval: billingIntervalSchema,
});

/** Plano visto pelo próprio criador. */
export const ownPlanSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  benefits: z.array(z.string()),
  status: planStatusSchema,
  position: z.number().int(),
  price: priceSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type OwnPlan = z.infer<typeof ownPlanSchema>;

export const planLimitsSchema = z.object({
  priceMinCents: z.number().int(),
  priceMaxCents: z.number().int(),
  maxActivePlans: z.number().int(),
});
export type PlanLimits = z.infer<typeof planLimitsSchema>;

export const ownPlansResponseSchema = z.object({
  plans: z.array(ownPlanSchema),
  limits: planLimitsSchema,
  /** Comissão em vigor para este criador hoje (D30), para mostrar quanto ele recebe. */
  commission: effectiveCommissionSchema,
});
export type OwnPlansResponse = z.infer<typeof ownPlansResponseSchema>;

/** Plano no perfil público: só o que quem visita precisa para decidir. */
export const publicPlanSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  benefits: z.array(z.string()),
  priceCents: z.number().int(),
  interval: billingIntervalSchema,
});
export type PublicPlan = z.infer<typeof publicPlanSchema>;

export const publicPlansResponseSchema = z.object({ plans: z.array(publicPlanSchema) });
