import { describe, expect, it } from "vitest";
import { financeParametersSchema } from "./finance.js";

const valid = {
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
};

describe("parâmetros financeiros", () => {
  it("aceita os valores provisórios", () => {
    expect(financeParametersSchema.parse(valid)).toEqual(valid);
  });

  it("recusa centavos fracionados, mínimo acima do máximo e ação desconhecida", () => {
    expect(financeParametersSchema.safeParse({ ...valid, payoutMinCents: 50.5 }).success).toBe(
      false,
    );
    expect(
      financeParametersSchema.safeParse({ ...valid, planPriceMinCents: 200_000 }).success,
    ).toBe(false);
    expect(
      financeParametersSchema.safeParse({ ...valid, duplicatePaymentAction: "IGNORE" }).success,
    ).toBe(false);
  });
});
