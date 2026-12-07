import type { SubscriptionStatus } from "@pc/db";
import { describe, expect, it } from "vitest";
import {
  addBillingMonth,
  canTransition,
  InvalidSubscriptionTransitionError,
  nextSubscriptionStatus,
  SUBSCRIPTION_TRANSITIONS,
  subscriptionGrantsAccess,
  type SubscriptionEvent,
} from "./subscription-state.js";

const STATUSES: SubscriptionStatus[] = [
  "PENDING_PAYMENT",
  "ACTIVE",
  "PAST_DUE",
  "CANCELED_AT_PERIOD_END",
  "EXPIRED",
  "REFUNDED",
  "CHARGEBACK",
];
const EVENTS = Object.keys(SUBSCRIPTION_TRANSITIONS) as SubscriptionEvent[];

/** A tabela do §9.2, escrita de novo aqui para conferir a do código. */
const EXPECTED: [SubscriptionStatus, SubscriptionEvent, SubscriptionStatus][] = [
  ["PENDING_PAYMENT", "FIRST_PAYMENT_CONFIRMED", "ACTIVE"],
  ["PENDING_PAYMENT", "FIRST_PAYMENT_FAILED", "EXPIRED"],
  ["ACTIVE", "RENEWAL_PAID", "ACTIVE"],
  ["PAST_DUE", "RENEWAL_PAID", "ACTIVE"],
  ["ACTIVE", "RENEWAL_FAILED", "PAST_DUE"],
  ["PAST_DUE", "GRACE_ENDED", "EXPIRED"],
  ["ACTIVE", "USER_CANCELED", "CANCELED_AT_PERIOD_END"],
  ["CANCELED_AT_PERIOD_END", "PERIOD_ENDED", "EXPIRED"],
  ["CANCELED_AT_PERIOD_END", "USER_REACTIVATED", "ACTIVE"],
  ["ACTIVE", "REFUNDED", "REFUNDED"],
  ["CANCELED_AT_PERIOD_END", "REFUNDED", "REFUNDED"],
  ["ACTIVE", "CHARGEBACK", "CHARGEBACK"],
  ["CANCELED_AT_PERIOD_END", "CHARGEBACK", "CHARGEBACK"],
  ["ACTIVE", "CREATOR_SUSPENDED", "CANCELED_AT_PERIOD_END"],
  ["PAST_DUE", "CREATOR_SUSPENDED", "EXPIRED"],
];

describe("máquina de estados da assinatura", () => {
  it.each(EXPECTED)("%s com %s vai para %s", (from, event, to) => {
    expect(nextSubscriptionStatus(from, event)).toBe(to);
  });

  it("toda outra combinação de estado e evento é recusada", () => {
    const valid = new Set(EXPECTED.map(([from, event]) => `${from}|${event}`));
    let invalid = 0;
    for (const from of STATUSES) {
      for (const event of EVENTS) {
        if (valid.has(`${from}|${event}`)) continue;
        invalid += 1;
        expect(canTransition(from, event)).toBe(false);
        expect(() => nextSubscriptionStatus(from, event)).toThrow(
          InvalidSubscriptionTransitionError,
        );
      }
    }
    expect(invalid).toBe(STATUSES.length * EVENTS.length - EXPECTED.length);
  });

  it("estados terminais não saem de lugar nenhum", () => {
    for (const from of ["EXPIRED", "REFUNDED", "CHARGEBACK"] as const) {
      for (const event of EVENTS) expect(canTransition(from, event)).toBe(false);
    }
  });
});

describe("acesso da assinatura", () => {
  const end = new Date("2027-01-10T12:00:00Z");
  const policy = { pastDueGraceDays: 3, pastDueKeepsAccess: true };
  const before = new Date("2027-01-10T11:59:59Z");
  const atEnd = end;

  it("ativa e cancelada no fim do período: acesso até o fim, exclusivo", () => {
    for (const status of ["ACTIVE", "CANCELED_AT_PERIOD_END"] as const) {
      expect(subscriptionGrantsAccess({ status, currentPeriodEnd: end }, before, policy)).toBe(
        true,
      );
      expect(subscriptionGrantsAccess({ status, currentPeriodEnd: end }, atEnd, policy)).toBe(
        false,
      );
    }
  });

  it("atrasada: acesso só durante a carência e se a política permitir", () => {
    const sub = { status: "PAST_DUE" as const, currentPeriodEnd: end };
    const inGrace = new Date("2027-01-13T11:59:59Z");
    const afterGrace = new Date("2027-01-13T12:00:00Z");
    expect(subscriptionGrantsAccess(sub, inGrace, policy)).toBe(true);
    expect(subscriptionGrantsAccess(sub, afterGrace, policy)).toBe(false);
    expect(subscriptionGrantsAccess(sub, before, { ...policy, pastDueKeepsAccess: false })).toBe(
      false,
    );
  });

  it("pendente, expirada, reembolsada e contestada não dão acesso", () => {
    for (const status of ["PENDING_PAYMENT", "EXPIRED", "REFUNDED", "CHARGEBACK"] as const) {
      expect(subscriptionGrantsAccess({ status, currentPeriodEnd: end }, before, policy)).toBe(
        false,
      );
    }
    expect(
      subscriptionGrantsAccess({ status: "ACTIVE", currentPeriodEnd: null }, before, policy),
    ).toBe(false);
  });
});

describe("período mensal", () => {
  it.each([
    ["2027-01-15T10:30:00.000Z", "2027-02-15T10:30:00.000Z"],
    ["2027-01-31T10:00:00.000Z", "2027-02-28T10:00:00.000Z"],
    ["2028-01-31T10:00:00.000Z", "2028-02-29T10:00:00.000Z"],
    ["2027-12-31T23:59:59.999Z", "2028-01-31T23:59:59.999Z"],
    ["2027-03-31T00:00:00.000Z", "2027-04-30T00:00:00.000Z"],
  ])("%s → %s", (start, end) => {
    expect(addBillingMonth(new Date(start)).toISOString()).toBe(end);
  });
});
