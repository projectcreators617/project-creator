import type { SubscriptionDetail } from "@pc/contracts";
import type { BadgeTone } from "@/components/ds/display";

/** Tom do selo de cada estado (o texto do selo sempre acompanha a cor). */
export const STATUS_TONE: Record<SubscriptionDetail["status"], BadgeTone> = {
  PENDING_PAYMENT: "warning",
  ACTIVE: "success",
  PAST_DUE: "warning",
  CANCELED_AT_PERIOD_END: "info",
  EXPIRED: "neutral",
  REFUNDED: "neutral",
  CHARGEBACK: "error",
};
