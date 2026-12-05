import { describe, expect, it } from "vitest";
import { BRAND } from "./brand.js";

describe("BRAND", () => {
  it("é imutável", () => {
    expect(Object.isFrozen(BRAND)).toBe(true);
    expect(BRAND.name.length).toBeGreaterThan(0);
  });
});
