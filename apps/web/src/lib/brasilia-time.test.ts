import { describe, expect, it } from "vitest";
import { brasiliaInputToIso, isoToBrasiliaInput } from "./brasilia-time";

describe("horário de Brasília nos campos de data", () => {
  it("converte nos dois sentidos com UTC−3", () => {
    expect(brasiliaInputToIso("2026-12-24T18:30")).toBe("2026-12-24T21:30:00.000Z");
    expect(isoToBrasiliaInput("2026-12-24T21:30:00.000Z")).toBe("2026-12-24T18:30");
  });

  it("recusa texto que não é data", () => {
    expect(brasiliaInputToIso("")).toBeNull();
    expect(brasiliaInputToIso("amanhã")).toBeNull();
  });
});
