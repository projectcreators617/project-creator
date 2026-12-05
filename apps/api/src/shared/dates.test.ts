import { describe, expect, it } from "vitest";
import { formatDateTimeSaoPaulo, todayInSaoPaulo } from "./dates.js";

describe("datas no fuso de São Paulo", () => {
  it("formata data e hora em pt-BR no horário de Brasília", () => {
    expect(formatDateTimeSaoPaulo(new Date("2026-12-05T13:30:00Z"))).toBe("05/12/2026 às 10:30");
  });

  it("o dia muda à meia-noite de Brasília, não à de UTC", () => {
    expect(todayInSaoPaulo(new Date("2026-12-05T02:59:00Z"))).toBe("2026-12-04");
    expect(todayInSaoPaulo(new Date("2026-12-05T03:00:00Z"))).toBe("2026-12-05");
  });
});
