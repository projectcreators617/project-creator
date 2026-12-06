import { describe, expect, it } from "vitest";
import { MoneyError } from "@pc/contracts";
import { formatBRL, formatDate, formatDateTime, formatNumber } from "./format";

// Intl usa espaço não separável entre "R$" e o número.
const normalize = (text: string) => text.replace(/\s/g, " ");

describe("formatBRL", () => {
  it.each([
    [0, "R$ 0,00"],
    [1, "R$ 0,01"],
    [1990, "R$ 19,90"],
    [100000, "R$ 1.000,00"],
    [123456789, "R$ 1.234.567,89"],
    [-2500, "-R$ 25,00"],
  ])("%i centavos → %s", (cents, expected) => {
    expect(normalize(formatBRL(cents))).toBe(expected);
  });

  it.each([19.9, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])("recusa %s", (value) => {
    expect(() => formatBRL(value)).toThrow(MoneyError);
  });
});

describe("datas", () => {
  it("usa o fuso de Brasília", () => {
    // 02:30 UTC de 06/12 ainda é 05/12 em Brasília (UTC-3).
    expect(formatDate("2026-12-06T02:30:00Z")).toBe("05/12/2026");
    expect(normalize(formatDateTime("2026-12-05T17:30:00Z"))).toBe("05/12/2026, 14:30");
  });
});

describe("formatNumber", () => {
  it("separa milhares com ponto", () => {
    expect(formatNumber(12345)).toBe("12.345");
  });
});
