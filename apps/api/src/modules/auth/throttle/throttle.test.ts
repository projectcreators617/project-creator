import { describe, expect, it } from "vitest";
import { ipThrottleValue, lockSecondsFor, THROTTLE } from "./throttle.service.js";

describe("lockSecondsFor", () => {
  it("não bloqueia antes do limite; depois dobra a cada falha até o teto", () => {
    const policy = THROTTLE.loginAccount; // limite 5, 1 min, teto 1 h
    expect(lockSecondsFor(policy, 4)).toBeNull();
    expect(lockSecondsFor(policy, 5)).toBe(60);
    expect(lockSecondsFor(policy, 6)).toBe(120);
    expect(lockSecondsFor(policy, 7)).toBe(240);
    expect(lockSecondsFor(policy, 11)).toBe(3600);
    expect(lockSecondsFor(policy, 1000)).toBe(3600);
  });
});

describe("ipThrottleValue", () => {
  it("IPv4 fica igual; IPv4 mapeado em IPv6 vira IPv4", () => {
    expect(ipThrottleValue("203.0.113.9")).toBe("203.0.113.9");
    expect(ipThrottleValue("::ffff:203.0.113.9")).toBe("203.0.113.9");
  });

  it("IPv6 do mesmo bloco /64 dá o mesmo valor; blocos diferentes, valores diferentes", () => {
    const a = ipThrottleValue("2001:db8:aa:1::1");
    expect(a).toBe("2001:db8:aa:1::/64");
    expect(ipThrottleValue("2001:0db8:00aa:0001:ffff:ffff:ffff:fffe")).toBe(a);
    expect(ipThrottleValue("2001:db8:aa:1:1234::9%eth0")).toBe(a);
    expect(ipThrottleValue("2001:db8:aa:2::1")).not.toBe(a);
    expect(ipThrottleValue("::1")).toBe("0:0:0:0::/64");
  });
});
