/**
 * Saldos e repasses do criador (PRODUCT_SPEC §10.7, D33–D35, D38). Repasses são simulados
 * até a aprovação do fundador. Documento e chave Pix só aparecem mascarados nas respostas.
 */
import { z } from "zod";
import { adminNoteSchema } from "#src/admin-finance";
import { isValidCnpj, isValidCpf, normalizePixKey, PIX_KEY_TYPES } from "#src/brazil";

export const PAYOUT_MESSAGES = {
  holderName: "Informe o nome completo do titular, como no documento.",
  documentCpf: "CPF inválido.",
  documentCnpj: "CNPJ inválido.",
  pixKey: "Chave Pix inválida para o tipo escolhido.",
  pixKeyPerson: "Chave CPF só para pessoa física e chave CNPJ só para pessoa jurídica.",
  pixKeyHolder: "A chave CPF ou CNPJ precisa ser o documento do titular.",
  code: "Informe o código de 6 dígitos do aplicativo autenticador ou um código de recuperação.",
  amount: "Informe o valor em reais.",
} as const;

export const personTypeSchema = z.enum(["INDIVIDUAL", "COMPANY"]);
export type PersonType = z.infer<typeof personTypeSchema>;
export const pixKeyTypeSchema = z.enum(PIX_KEY_TYPES);
export const payoutStatusSchema = z.enum([
  "REQUESTED",
  "APPROVED",
  "PROCESSING",
  "PAID",
  "FAILED",
  "REJECTED",
]);
export type PayoutStatus = z.infer<typeof payoutStatusSchema>;

/** Código do segundo fator: mexer em dinheiro e dados de recebimento pede confirmação. */
const secondFactorCode = z
  .string()
  .trim()
  .min(6, PAYOUT_MESSAGES.code)
  .max(32, PAYOUT_MESSAGES.code);

export const payoutAccountInputSchema = z
  .object({
    personType: personTypeSchema,
    holderName: z.string().trim().min(2, PAYOUT_MESSAGES.holderName).max(200),
    document: z.string().trim().min(1).max(30),
    pixKeyType: pixKeyTypeSchema,
    pixKey: z.string().trim().min(1, PAYOUT_MESSAGES.pixKey).max(100),
    code: secondFactorCode,
  })
  .superRefine((value, ctx) => {
    const individual = value.personType === "INDIVIDUAL";
    if (individual ? !isValidCpf(value.document) : !isValidCnpj(value.document)) {
      ctx.addIssue({
        code: "custom",
        path: ["document"],
        message: individual ? PAYOUT_MESSAGES.documentCpf : PAYOUT_MESSAGES.documentCnpj,
      });
      return;
    }
    const key = normalizePixKey(value.pixKeyType, value.pixKey);
    if (key === null) {
      ctx.addIssue({ code: "custom", path: ["pixKey"], message: PAYOUT_MESSAGES.pixKey });
      return;
    }
    if (
      (value.pixKeyType === "CPF" && !individual) ||
      (value.pixKeyType === "CNPJ" && individual)
    ) {
      ctx.addIssue({ code: "custom", path: ["pixKeyType"], message: PAYOUT_MESSAGES.pixKeyPerson });
      return;
    }
    if (
      (value.pixKeyType === "CPF" || value.pixKeyType === "CNPJ") &&
      key !== normalizePixKey(value.pixKeyType, value.document)
    ) {
      ctx.addIssue({ code: "custom", path: ["pixKey"], message: PAYOUT_MESSAGES.pixKeyHolder });
    }
  });
export type PayoutAccountInput = z.infer<typeof payoutAccountInputSchema>;

export const payoutAccountSchema = z.object({
  id: z.uuid(),
  personType: personTypeSchema,
  holderName: z.string(),
  documentMasked: z.string(),
  pixKeyType: pixKeyTypeSchema,
  pixKeyMasked: z.string(),
  /** Conferência simulada no sandbox: a chave não foi consultada num provedor real. */
  simulatedCheck: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type PayoutAccount = z.infer<typeof payoutAccountSchema>;

export const payoutSchema = z.object({
  id: z.uuid(),
  amountCents: z.number().int(),
  status: payoutStatusSchema,
  isTest: z.boolean(),
  pixKeyMasked: z.string(),
  rejectionReason: z.string().nullable(),
  failureReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
  paidAt: z.iso.datetime().nullable(),
});
export type Payout = z.infer<typeof payoutSchema>;

/** O que ainda impede pedir repasse (a tela mostra cada item). */
export const payoutBlockerSchema = z.enum([
  "KYC",
  "TWO_FACTOR",
  "ACCOUNT",
  "ACCOUNT_LOCKED",
  "OPEN_PAYOUT",
  "BELOW_MINIMUM",
]);
export type PayoutBlocker = z.infer<typeof payoutBlockerSchema>;

export const creatorFinanceSchema = z.object({
  /** Saldos derivados do ledger. Disponível pode ser negativo depois de contestação (D38). */
  pendingCents: z.number().int(),
  availableCents: z.number().int(),
  inPayoutCents: z.number().int(),
  paidOutCents: z.number().int(),
  balanceReleaseDays: z.number().int(),
  payoutMinCents: z.number().int(),
  account: payoutAccountSchema.nullable(),
  /** Até quando os repasses ficam bloqueados por mudança nos dados de recebimento. */
  accountLockedUntil: z.iso.datetime().nullable(),
  blockers: z.array(payoutBlockerSchema),
  payouts: z.array(payoutSchema),
});
export type CreatorFinance = z.infer<typeof creatorFinanceSchema>;

export const payoutRequestInputSchema = z.object({
  amountCents: z.number({ error: PAYOUT_MESSAGES.amount }).int().positive(PAYOUT_MESSAGES.amount),
  code: secondFactorCode,
});

export const adminPayoutSchema = payoutSchema.extend({
  creator: z.object({ id: z.uuid(), handle: z.string(), publicName: z.string() }),
  holderName: z.string(),
  documentMasked: z.string(),
  pixKeyType: pixKeyTypeSchema,
});
export type AdminPayout = z.infer<typeof adminPayoutSchema>;

export const adminPayoutsQuerySchema = z.object({ status: payoutStatusSchema.optional() });
export const adminPayoutsResponseSchema = z.object({ items: z.array(adminPayoutSchema) });
export const adminPayoutRejectInputSchema = z.object({ reason: adminNoteSchema });

// --- Métricas e extrato do criador (§4.2) -----------------------------------------------------

export const CREATOR_METRICS_PERIODS = [7, 30, 90] as const;
export const creatorMetricsQuerySchema = z.object({
  days: z.enum(["7", "30", "90"]).default("30"),
});

export const creatorMetricsSchema = z.object({
  days: z.number().int(),
  /** Assinaturas com acesso agora (ativas, canceladas no fim do período e atrasadas). */
  activeSubscribers: z.number().int(),
  newSubscribers: z.number().int(),
  canceledSubscribers: z.number().int(),
  grossCents: z.number().int(),
  feesCents: z.number().int(),
  commissionCents: z.number().int(),
  netCents: z.number().int(),
  /** Devolvido no período (reembolsos e contestações). */
  returnedCents: z.number().int(),
  publishedPosts: z.number().int(),
  /** Novas assinaturas por mês, últimos 6 meses (mês "AAAA-MM", fuso de São Paulo). */
  growth: z.array(z.object({ month: z.string(), subscribers: z.number().int() })),
  /** Inclui registros do ambiente de teste. */
  includesTest: z.boolean(),
});
export type CreatorMetrics = z.infer<typeof creatorMetricsSchema>;

export const statementEntrySchema = z.object({
  paymentId: z.uuid(),
  confirmedAt: z.iso.datetime(),
  planName: z.string().nullable(),
  method: z.enum(["PIX", "CARD"]),
  status: z.enum(["CONFIRMED", "REFUNDED", "CHARGED_BACK"]),
  grossCents: z.number().int(),
  feeCents: z.number().int(),
  commissionBasisPoints: z.number().int(),
  commissionCents: z.number().int(),
  netCents: z.number().int(),
  /** Já liberado para o saldo disponível (D33). */
  released: z.boolean(),
  isTest: z.boolean(),
});
export type StatementEntry = z.infer<typeof statementEntrySchema>;
export const statementQuerySchema = z.object({ cursor: z.uuid().optional() });
export const statementResponseSchema = z.object({
  entries: z.array(statementEntrySchema),
  nextCursor: z.uuid().nullable(),
});
export type StatementResponse = z.infer<typeof statementResponseSchema>;
