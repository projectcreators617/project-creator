import { describe, expect, it } from "vitest";
import { prisma, setupAuthHarness } from "../../test/auth-harness.js";
import { getFinanceParameters } from "./settings.service.js";

setupAuthHarness();

describe("parâmetros financeiros", () => {
  it("o seed:base cria os valores provisórios do fundador, válidos pelo contrato", async () => {
    expect(await getFinanceParameters(prisma)).toEqual({
      planPriceMinCents: 500,
      planPriceMaxCents: 100_000,
      balanceReleaseDays: 14,
      payoutMinCents: 5_000,
      payoutDetailsLockHours: 48,
      pastDueGraceDays: 3,
      pastDueKeepsAccess: true,
      pixRenewalLeadDays: 3,
      firstPaymentExpiryHours: 24,
      allowNegativeCreatorBalance: true,
      firstChargeRefundDays: 7,
      duplicatePaymentAction: "ALERT",
    });
  });
});
