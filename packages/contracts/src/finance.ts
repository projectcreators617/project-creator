/**
 * Parâmetros financeiros (DECISIONS §3 e §4). Moram em configuração (`PlatformSetting`
 * `finance.parameters`), nunca no código: os valores provisórios do fundador estão no
 * seed:base (packages/db). A comissão tem tabela própria, com histórico, global e por criador (D30).
 */
import { z } from "zod";

const cents = z.number().int().nonnegative();
const days = z.number().int().min(0).max(365);

export const financeParametersSchema = z
  .object({
    /** D37: preço mínimo e máximo de plano. */
    planPriceMinCents: cents,
    planPriceMaxCents: cents,
    /** D33: dias entre a confirmação do pagamento e o saldo ficar disponível. */
    balanceReleaseDays: days,
    /** D34: valor mínimo de repasse. */
    payoutMinCents: cents,
    /** Horas de bloqueio de repasse após mudar os dados de recebimento (§10.7). */
    payoutDetailsLockHours: z.number().int().min(0).max(720),
    /** D36: dias em PAST_DUE antes de expirar. */
    pastDueGraceDays: days,
    /** §9.2: assinatura em PAST_DUE mantém o acesso durante a carência. */
    pastDueKeepsAccess: z.boolean(),
    /** §9.2: dias de antecedência da cobrança Pix de renovação. */
    pixRenewalLeadDays: days,
    /** Horas para pagar a primeira cobrança antes de a assinatura expirar. */
    firstPaymentExpiryHours: z.number().int().min(1).max(720),
    /** D38: saldo do criador pode ficar negativo após chargeback. */
    allowNegativeCreatorBalance: z.boolean(),
    /** D51: dias para reembolso integral da primeira cobrança. */
    firstChargeRefundDays: days,
    /** §10.8: o que fazer com pagamento duplicado do mesmo período. */
    duplicatePaymentAction: z.enum(["ALERT", "REFUND"]),
  })
  .refine((value) => value.planPriceMinCents <= value.planPriceMaxCents, {
    path: ["planPriceMaxCents"],
    message: "O preço máximo precisa ser maior ou igual ao mínimo.",
  });
export type FinanceParameters = z.infer<typeof financeParametersSchema>;

const count = z.number().int().min(1).max(10_000);

/**
 * Limites do antifraude básico (§10.4). Moram em `PlatformSetting` `risk.parameters` (seed:base),
 * nunca no código; valores provisórios.
 */
export const riskParametersSchema = z.object({
  /** Cartões recusados na última hora que bloqueiam novas tentativas de checkout do usuário. */
  checkoutDeclinesPerHour: count,
  /** Cartões recusados de um usuário em 24 horas que geram alerta. */
  alertCardDeclinesPerDay: count,
  /** Conta "recém-criada": até esta idade, em dias. */
  newAccountDays: z.number().int().min(1).max(90),
  /** Assinaturas novas de contas recém-criadas para o mesmo criador, em 24 horas, que geram alerta. */
  alertNewAccountSubscriptionsPerDay: count,
  /** Contestação: mínimo de casos em 90 dias e taxa (em pontos-base) sobre os pagamentos confirmados. */
  alertChargebackMinCount: count,
  alertChargebackRateBasisPoints: z.number().int().min(1).max(10_000),
});
export type RiskParameters = z.infer<typeof riskParametersSchema>;
