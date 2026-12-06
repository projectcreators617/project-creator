/**
 * Estados da cobrança (Payment). Regra pura, sem banco, testada transição por transição.
 *
 * - Pendente vira confirmado, recusado, expirado ou cancelado.
 * - Dinheiro que entra nunca é ignorado: confirmação depois de expirar, cancelar ou recusar
 *   é aplicada e marcada como "fora de hora" (a assinatura decide o que fazer, T5/T7).
 * - Confirmado só vira reembolsado ou contestado; esses dois são finais.
 */
import type { PaymentStatus } from "@pc/db";
import type { ProviderChargeStatus } from "../../providers/payments/index.js";

export const STATUS_FROM_PROVIDER: Record<ProviderChargeStatus, PaymentStatus> = {
  PENDING: "PENDING",
  PAID: "CONFIRMED",
  FAILED: "FAILED",
  EXPIRED: "EXPIRED",
  CANCELED: "CANCELED",
  REFUNDED: "REFUNDED",
  CHARGEBACK: "CHARGED_BACK",
};

/** Dinheiro que entrou e saiu: só a partir de confirmado. */
const RETURNED = new Set<PaymentStatus>(["REFUNDED", "CHARGED_BACK"]);
/** Encerrada sem dinheiro: o dinheiro ainda pode chegar fora de hora. */
const UNPAID_END = new Set<PaymentStatus>(["FAILED", "EXPIRED", "CANCELED"]);

export type PaymentTransition =
  { kind: "apply"; late: boolean } | { kind: "same" } | { kind: "invalid" };

export function paymentTransition(from: PaymentStatus, to: PaymentStatus): PaymentTransition {
  if (from === to) return { kind: "same" };
  if (RETURNED.has(to))
    return from === "CONFIRMED" ? { kind: "apply", late: false } : { kind: "invalid" };
  if (from === "PENDING") return { kind: "apply", late: false };
  if (to === "CONFIRMED" && UNPAID_END.has(from)) return { kind: "apply", late: true };
  return { kind: "invalid" };
}
