/**
 * Administração financeira (§4.4, §10.9): pagamentos, reembolso concedido pela administração
 * (D52) e fila de divergências da conciliação. A API exige papel administrativo e 2FA; mudar
 * dinheiro ou resolver divergência é só do SUPER_ADMIN.
 */
import { z } from "zod";
import {
  paymentMethodSchema,
  paymentStatusSchema,
  refundReasonSchema,
  refundStatusSchema,
} from "#src/subscriptions";

export const ADMIN_FINANCE_MESSAGES = {
  noteRequired: "Explique o motivo (mínimo de 10 caracteres).",
  noteTooLong: "O motivo pode ter no máximo 500 caracteres.",
} as const;

export const adminNoteSchema = z
  .string()
  .trim()
  .min(10, ADMIN_FINANCE_MESSAGES.noteRequired)
  .max(500, ADMIN_FINANCE_MESSAGES.noteTooLong);

export const adminPaymentsQuerySchema = z.object({
  status: paymentStatusSchema.optional(),
  /** Só cobranças excedentes (pagamento em dobro ou depois do fim). */
  surplus: z.enum(["true"]).optional(),
  cursor: z.uuid().optional(),
});
export type AdminPaymentsQuery = z.infer<typeof adminPaymentsQuerySchema>;

export const adminPaymentSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  confirmedAt: z.iso.datetime().nullable(),
  amountCents: z.number().int().positive(),
  providerFeeCents: z.number().int().nonnegative().nullable(),
  method: paymentMethodSchema,
  status: paymentStatusSchema,
  isTest: z.boolean(),
  surplus: z.boolean(),
  lateConfirmation: z.boolean(),
  payer: z.object({ displayName: z.string(), email: z.string() }),
  creator: z.object({ handle: z.string(), publicName: z.string() }),
  subscriptionId: z.uuid().nullable(),
  refund: z
    .object({
      status: refundStatusSchema,
      reason: refundReasonSchema,
      failureReason: z.string().nullable(),
      note: z.string().nullable(),
    })
    .nullable(),
  chargedBackAt: z.iso.datetime().nullable(),
  /** A administração pode conceder reembolso agora (cobrança confirmada sem reembolso em curso). */
  canRefund: z.boolean(),
});
export type AdminPayment = z.infer<typeof adminPaymentSchema>;

export const adminPaymentsResponseSchema = z.object({
  payments: z.array(adminPaymentSchema),
  nextCursor: z.uuid().nullable(),
});
export type AdminPaymentsResponse = z.infer<typeof adminPaymentsResponseSchema>;

export const adminRefundInputSchema = z.object({ note: adminNoteSchema });
export type AdminRefundInput = z.infer<typeof adminRefundInputSchema>;

export const reconciliationIssueKindSchema = z.enum([
  "STATUS_MISMATCH",
  "AMOUNT_MISMATCH",
  "UNKNOWN_CHARGE",
  "DUPLICATE_PAYMENT",
  "PAYMENT_AFTER_END",
  "REFUND_FAILED",
  "LEDGER_UNBALANCED",
  "CARD_DECLINES",
  "NEW_ACCOUNT_SUBSCRIPTIONS",
  "CHARGEBACK_RATE",
]);
export type ReconciliationIssueKindValue = z.infer<typeof reconciliationIssueKindSchema>;

export const reconciliationIssueStatusSchema = z.enum(["OPEN", "RESOLVED"]);

export const reconciliationQuerySchema = z.object({
  status: reconciliationIssueStatusSchema.default("OPEN"),
});

export const reconciliationIssueSchema = z.object({
  id: z.uuid(),
  kind: reconciliationIssueKindSchema,
  status: reconciliationIssueStatusSchema,
  createdAt: z.iso.datetime(),
  paymentId: z.uuid().nullable(),
  providerChargeId: z.string().nullable(),
  /** O que foi encontrado: ids, valores em centavos e estados dos dois lados. */
  details: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  resolvedAt: z.iso.datetime().nullable(),
  resolutionNote: z.string().nullable(),
  resolvedBy: z.string().nullable(),
});
export type ReconciliationIssue = z.infer<typeof reconciliationIssueSchema>;

export const reconciliationIssuesResponseSchema = z.object({
  issues: z.array(reconciliationIssueSchema),
});
export type ReconciliationIssuesResponse = z.infer<typeof reconciliationIssuesResponseSchema>;

export const resolveIssueInputSchema = z.object({ note: adminNoteSchema });
export type ResolveIssueInput = z.infer<typeof resolveIssueInputSchema>;
