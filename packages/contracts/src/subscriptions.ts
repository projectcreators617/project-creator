/**
 * Checkout e assinatura (§4.1, §9). O estado da assinatura só muda no backend; o site
 * apenas mostra o que a API devolve e pergunta de novo enquanto a cobrança está pendente.
 */
import { z } from "zod";

export const paymentMethodSchema = z.enum(["PIX", "CARD"]);
export type PaymentMethodValue = z.infer<typeof paymentMethodSchema>;

export const subscriptionStatusSchema = z.enum([
  "PENDING_PAYMENT",
  "ACTIVE",
  "PAST_DUE",
  "CANCELED_AT_PERIOD_END",
  "EXPIRED",
  "REFUNDED",
  "CHARGEBACK",
]);
export type SubscriptionStatusValue = z.infer<typeof subscriptionStatusSchema>;

export const paymentStatusSchema = z.enum([
  "PENDING",
  "CONFIRMED",
  "FAILED",
  "EXPIRED",
  "CANCELED",
  "REFUNDED",
  "CHARGED_BACK",
]);
export type PaymentStatusValue = z.infer<typeof paymentStatusSchema>;

export const CHECKOUT_MESSAGES = {
  cardTokenRequired: "Escolha o cartão.",
} as const;

/** Por que o usuário não pode assinar este plano agora (null: pode). */
export const checkoutBlockerSchema = z.enum(["self", "exists", "unavailable"]);
export type CheckoutBlocker = z.infer<typeof checkoutBlockerSchema>;

export const checkoutSummarySchema = z.object({
  plan: z.object({
    id: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    benefits: z.array(z.string()),
    priceCents: z.number().int().positive(),
    interval: z.enum(["MONTHLY"]),
  }),
  creator: z.object({ handle: z.string(), publicName: z.string() }),
  /** Fim do primeiro período se o pagamento for confirmado agora: data da próxima cobrança. */
  nextChargeAt: z.iso.datetime(),
  /** Política de cancelamento e reembolso, montada no site a partir destes valores (§9.3). */
  policy: z.object({
    firstChargeRefundDays: z.number().int().nonnegative(),
    pixExpiryHours: z.number().int().positive(),
  }),
  methods: z.array(paymentMethodSchema),
  blocker: checkoutBlockerSchema.nullable(),
  /** Assinatura em aberto com este criador, para o usuário retomar ou ver. */
  existingSubscriptionId: z.uuid().nullable(),
  /** Ambiente de teste: nenhuma cobrança real (§10.3). */
  sandbox: z.boolean(),
  /** Só no ambiente de teste: cartões fictícios do simulador (não há SDK de cartão). */
  sandboxCards: z
    .array(z.object({ token: z.string(), outcome: z.enum(["approve", "decline", "pending"]) }))
    .nullable(),
});
export type CheckoutSummary = z.infer<typeof checkoutSummarySchema>;

export const checkoutInputSchema = z
  .object({
    planId: z.uuid(),
    method: paymentMethodSchema,
    /** Token do cartão gerado pelo SDK do provedor no navegador. Nunca o número do cartão. */
    cardToken: z.string().trim().min(1).max(200).optional(),
  })
  .refine((value) => value.method !== "CARD" || Boolean(value.cardToken), {
    path: ["cardToken"],
    message: CHECKOUT_MESSAGES.cardTokenRequired,
  });
export type CheckoutInput = z.infer<typeof checkoutInputSchema>;

export const refundStatusSchema = z.enum(["REQUESTED", "SUCCEEDED", "FAILED"]);
export type RefundStatusValue = z.infer<typeof refundStatusSchema>;

export const refundReasonSchema = z.enum([
  "FIRST_CHARGE_WINDOW",
  "ADMIN_GRANTED",
  "DUPLICATE_PAYMENT",
  "PAYMENT_AFTER_END",
]);
export type RefundReasonValue = z.infer<typeof refundReasonSchema>;

export const subscriptionPaymentSchema = z.object({
  id: z.uuid(),
  status: paymentStatusSchema,
  method: paymentMethodSchema,
  amountCents: z.number().int().positive(),
  /** Pix "copia e cola" (no ambiente de teste, um texto que não paga nada). */
  pixCopyPaste: z.string().nullable(),
  expiresAt: z.iso.datetime().nullable(),
  failureReason: z.string().nullable(),
  /** Andamento do reembolso desta cobrança, se houver. */
  refundStatus: refundStatusSchema.nullable(),
});
export type SubscriptionPayment = z.infer<typeof subscriptionPaymentSchema>;

export const subscriptionDetailSchema = z.object({
  id: z.uuid(),
  status: subscriptionStatusSchema,
  plan: z.object({ id: z.uuid(), name: z.string() }),
  creator: z.object({ handle: z.string(), publicName: z.string() }),
  amountCents: z.number().int().positive(),
  method: paymentMethodSchema,
  currentPeriodEnd: z.iso.datetime().nullable(),
  canceledAt: z.iso.datetime().nullable(),
  /** Fim da carência quando o pagamento está atrasado (D36); nulo nos outros estados. */
  graceEndsAt: z.iso.datetime().nullable(),
  /** Ações que a API aceita agora (D50): cancelar e desfazer o cancelamento. */
  canCancel: z.boolean(),
  canReactivate: z.boolean(),
  /**
   * Até quando o assinante pode pedir o reembolso integral da primeira cobrança (D51). Nulo
   * quando não cabe (fora do prazo, renovação, já pedido).
   */
  refundableUntil: z.iso.datetime().nullable(),
  /** Cobrança mais recente desta assinatura. */
  payment: subscriptionPaymentSchema.nullable(),
  sandbox: z.boolean(),
});
export type SubscriptionDetail = z.infer<typeof subscriptionDetailSchema>;

/** Cenários que a tela de teste oferece (o simulador tem outros, usados nos testes). */
export const sandboxScenarioSchema = z.enum(["pay", "fail", "expire", "chargeback"]);
export type SandboxScenarioValue = z.infer<typeof sandboxScenarioSchema>;

export const ownSubscriptionsResponseSchema = z.object({
  subscriptions: z.array(subscriptionDetailSchema),
});
export type OwnSubscriptionsResponse = z.infer<typeof ownSubscriptionsResponseSchema>;
