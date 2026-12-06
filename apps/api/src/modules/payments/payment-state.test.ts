import { describe, expect, it } from "vitest";
import type { PaymentStatus } from "@pc/db";
import { paymentTransition, STATUS_FROM_PROVIDER } from "./payment-state.js";

const ALL: PaymentStatus[] = ["PENDING", "CONFIRMED", "FAILED", "EXPIRED", "CANCELED"];

describe("transições da cobrança", () => {
  it("pendente vai para qualquer estado final", () => {
    for (const to of ["CONFIRMED", "FAILED", "EXPIRED", "CANCELED"] as const) {
      expect(paymentTransition("PENDING", to)).toEqual({ kind: "apply", late: false });
    }
  });

  it("confirmação depois de recusar, expirar ou cancelar é aplicada como fora de hora", () => {
    for (const from of ["FAILED", "EXPIRED", "CANCELED"] as const) {
      expect(paymentTransition(from, "CONFIRMED")).toEqual({ kind: "apply", late: true });
    }
  });

  it("confirmado nunca volta, e estado final não vira outro estado final", () => {
    for (const to of ALL.filter((status) => status !== "CONFIRMED")) {
      expect(paymentTransition("CONFIRMED", to)).toEqual({ kind: "invalid" });
    }
    for (const from of ["FAILED", "EXPIRED", "CANCELED"] as const) {
      for (const to of ["PENDING", "FAILED", "EXPIRED", "CANCELED"] as const) {
        if (from === to) continue;
        expect(paymentTransition(from, to)).toEqual({ kind: "invalid" });
      }
    }
  });

  it("mesmo estado não muda nada", () => {
    for (const status of ALL) expect(paymentTransition(status, status)).toEqual({ kind: "same" });
  });

  it("traduz o estado do provedor", () => {
    expect(STATUS_FROM_PROVIDER.PAID).toBe("CONFIRMED");
    expect(STATUS_FROM_PROVIDER.PENDING).toBe("PENDING");
  });
});
