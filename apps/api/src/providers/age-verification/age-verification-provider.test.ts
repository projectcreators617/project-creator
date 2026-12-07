import { describe, expect, it } from "vitest";
import { ageOn, SandboxAgeVerificationProvider } from "./age-verification-provider.js";

describe("verificação de idade (sandbox)", () => {
  it("conta a idade pelo aniversário, inclusive 29 de fevereiro", () => {
    const now = new Date("2026-12-07T12:00:00Z");
    expect(ageOn(new Date("2008-12-07T00:00:00Z"), now)).toBe(18);
    expect(ageOn(new Date("2008-12-08T00:00:00Z"), now)).toBe(17);
    expect(ageOn(new Date("2008-02-29T00:00:00Z"), new Date("2026-02-28T12:00:00Z"))).toBe(17);
    expect(ageOn(new Date("2008-02-29T00:00:00Z"), new Date("2026-03-01T12:00:00Z"))).toBe(18);
  });

  it("devolve autodeclaração, nunca marcada como confiável", async () => {
    const provider = new SandboxAgeVerificationProvider();
    const now = new Date("2026-12-07T12:00:00Z");
    const adult = await provider.verify({
      userId: "u1",
      declaredBirthDate: new Date("1990-05-10T00:00:00Z"),
      now,
    });
    expect(adult).toMatchObject({ outcome: "ADULT", method: "SELF_DECLARED", reliable: false });
    const minor = await provider.verify({
      userId: "u2",
      declaredBirthDate: new Date("2010-01-01T00:00:00Z"),
      now,
    });
    expect(minor.outcome).toBe("MINOR");
  });
});
