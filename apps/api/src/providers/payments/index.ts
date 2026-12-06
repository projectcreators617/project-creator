import type { PrismaClient } from "@pc/db";
import type { Config } from "../../config/env.js";
import type { PaymentProvider } from "./payment-provider.js";
import { SandboxPaymentProvider, type WebhookDelivery } from "./sandbox-payment-provider.js";

export * from "./payment-provider.js";

/**
 * Provedor conforme PAYMENTS_MODE. Só existe o simulador: "live" já é recusado na
 * configuração até o fundador escolher o provedor (D39) e aprovar o modo real.
 */
export function createPaymentProvider(
  config: Pick<Config, "PAYMENTS_MODE" | "PAYMENTS_SANDBOX_WEBHOOK_SECRET">,
  prisma: PrismaClient,
  deliver: WebhookDelivery | null = null,
): PaymentProvider {
  switch (config.PAYMENTS_MODE) {
    case "sandbox":
      return new SandboxPaymentProvider(prisma, config.PAYMENTS_SANDBOX_WEBHOOK_SECRET, deliver);
    case "live":
      throw new Error("PAYMENTS_MODE=live não tem provedor configurado (D39).");
  }
}
