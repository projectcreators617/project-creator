/**
 * Máquina de estados da assinatura (§9.2). Regra pura, sem banco: cada transição válida
 * está escrita aqui e qualquer outra é erro. Quem chama decide a partir de um evento
 * confirmado no backend (cobrança, job ou ação do assinante), nunca do navegador.
 */
import type { SubscriptionStatus } from "@pc/db";

export type SubscriptionEvent =
  /** Primeira cobrança confirmada. */
  | "FIRST_PAYMENT_CONFIRMED"
  /** Prazo da primeira cobrança esgotado (recusada, expirada ou cancelada). */
  | "FIRST_PAYMENT_FAILED"
  /** Renovação paga (também durante a carência). */
  | "RENEWAL_PAID"
  /** Falha na cobrança da renovação. */
  | "RENEWAL_FAILED"
  /** Carência de PAST_DUE esgotada (D36). */
  | "GRACE_ENDED"
  /** Assinante cancelou: acesso até o fim do período pago (D50). */
  | "USER_CANCELED"
  /** Assinante desfez o cancelamento antes do fim do período. */
  | "USER_REACTIVATED"
  /** Fim do período de uma assinatura cancelada. */
  | "PERIOD_ENDED"
  | "REFUNDED"
  | "CHARGEBACK"
  /** Criador suspenso (D53): sem renovação; quem pagou fica até o fim do período. */
  | "CREATOR_SUSPENDED";

/** Transições permitidas: evento → (estado de origem → estado de destino). */
export const SUBSCRIPTION_TRANSITIONS: Readonly<
  Record<SubscriptionEvent, Partial<Record<SubscriptionStatus, SubscriptionStatus>>>
> = {
  FIRST_PAYMENT_CONFIRMED: { PENDING_PAYMENT: "ACTIVE" },
  FIRST_PAYMENT_FAILED: { PENDING_PAYMENT: "EXPIRED" },
  RENEWAL_PAID: { ACTIVE: "ACTIVE", PAST_DUE: "ACTIVE" },
  RENEWAL_FAILED: { ACTIVE: "PAST_DUE" },
  GRACE_ENDED: { PAST_DUE: "EXPIRED" },
  USER_CANCELED: { ACTIVE: "CANCELED_AT_PERIOD_END" },
  USER_REACTIVATED: { CANCELED_AT_PERIOD_END: "ACTIVE" },
  PERIOD_ENDED: { CANCELED_AT_PERIOD_END: "EXPIRED" },
  REFUNDED: { ACTIVE: "REFUNDED", CANCELED_AT_PERIOD_END: "REFUNDED" },
  CHARGEBACK: { ACTIVE: "CHARGEBACK", CANCELED_AT_PERIOD_END: "CHARGEBACK" },
  CREATOR_SUSPENDED: { ACTIVE: "CANCELED_AT_PERIOD_END", PAST_DUE: "EXPIRED" },
};

export class InvalidSubscriptionTransitionError extends Error {
  constructor(
    readonly from: SubscriptionStatus,
    readonly event: SubscriptionEvent,
  ) {
    super(`Transição de assinatura não permitida: ${from} com ${event}.`);
    this.name = "InvalidSubscriptionTransitionError";
  }
}

/** Estado de destino, ou erro se a transição não existe. */
export function nextSubscriptionStatus(
  from: SubscriptionStatus,
  event: SubscriptionEvent,
): SubscriptionStatus {
  const to = SUBSCRIPTION_TRANSITIONS[event][from];
  if (!to) throw new InvalidSubscriptionTransitionError(from, event);
  return to;
}

export function canTransition(from: SubscriptionStatus, event: SubscriptionEvent): boolean {
  return SUBSCRIPTION_TRANSITIONS[event][from] !== undefined;
}

/** Estados que terminam a assinatura: não voltam e liberam uma nova. */
export const TERMINAL_SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  "EXPIRED",
  "REFUNDED",
  "CHARGEBACK",
];

/** Estados que ainda ocupam a vaga de "uma assinatura por criador" (índice parcial). */
export const OPEN_SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  "PENDING_PAYMENT",
  "ACTIVE",
  "PAST_DUE",
  "CANCELED_AT_PERIOD_END",
];

export interface AccessPolicy {
  /** D36: dias de carência em PAST_DUE. */
  pastDueGraceDays: number;
  /** §9.2: PAST_DUE mantém o acesso durante a carência. */
  pastDueKeepsAccess: boolean;
}

const DAY_MS = 86_400_000;

/**
 * Direito de acesso no instante `now` (§9.2): estado com acesso e dentro do período pago;
 * PAST_DUE só durante a carência, se a política permitir.
 */
export function subscriptionGrantsAccess(
  subscription: { status: SubscriptionStatus; currentPeriodEnd: Date | null },
  now: Date,
  policy: AccessPolicy,
): boolean {
  const end = subscription.currentPeriodEnd;
  if (!end) return false;
  switch (subscription.status) {
    case "ACTIVE":
    case "CANCELED_AT_PERIOD_END":
      return now < end;
    case "PAST_DUE":
      return (
        policy.pastDueKeepsAccess &&
        now.getTime() < end.getTime() + policy.pastDueGraceDays * DAY_MS
      );
    default:
      return false;
  }
}

/**
 * Fim do período mensal: mesmo dia do mês seguinte; se o mês não tem esse dia, o último
 * dia dele (31/01 → 28/02 ou 29/02). Calculado em UTC.
 */
export function addBillingMonth(start: Date): Date {
  const year = start.getUTCFullYear();
  const month = start.getUTCMonth() + 1;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const day = Math.min(start.getUTCDate(), lastDay);
  return new Date(
    Date.UTC(
      year,
      month,
      day,
      start.getUTCHours(),
      start.getUTCMinutes(),
      start.getUTCSeconds(),
      start.getUTCMilliseconds(),
    ),
  );
}
