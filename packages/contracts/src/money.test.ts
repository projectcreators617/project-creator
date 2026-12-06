import { describe, expect, it } from "vitest";
import {
  addCents,
  assertBasisPoints,
  assertCents,
  basisPointsToInput,
  breakdownTransaction,
  centsToInput,
  formatBasisPoints,
  formatBRL,
  MoneyError,
  parseBasisPointsInput,
  parseBRLInput,
  percentOfCents,
  subtractCents,
} from "./money.js";

describe("centavos", () => {
  it("aceita só inteiros seguros", () => {
    expect(assertCents(0)).toBe(0);
    expect(assertCents(-150)).toBe(-150);
    for (const bad of [1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => assertCents(bad)).toThrow(MoneyError);
    }
    expect(() => assertCents(0.1, "preço")).toThrow(/preço/);
  });

  it("pontos-base entre 0 e 10000", () => {
    expect(assertBasisPoints(0)).toBe(0);
    expect(assertBasisPoints(10_000)).toBe(10_000);
    for (const bad of [-1, 10_001, 12.5]) expect(() => assertBasisPoints(bad)).toThrow(MoneyError);
  });

  it("soma e subtrai sem perder precisão e recusa estouro", () => {
    expect(addCents()).toBe(0);
    expect(addCents(10, 20, -5)).toBe(25);
    expect(subtractCents(1000, 1999)).toBe(-999);
    expect(() => addCents(Number.MAX_SAFE_INTEGER, 1)).toThrow(/limite seguro/);
    expect(() => subtractCents(Number.MIN_SAFE_INTEGER, 1)).toThrow(/limite seguro/);
    expect(() => addCents(1, 0.5)).toThrow(MoneyError);
  });
});

describe("percentual (D32: arredonda para baixo)", () => {
  it("calcula em pontos-base e descarta a fração de centavo", () => {
    expect(percentOfCents(1990, 1500)).toBe(298); // 298,5 → 298
    expect(percentOfCents(1000, 1500)).toBe(150);
    expect(percentOfCents(1, 9999)).toBe(0);
    expect(percentOfCents(0, 1500)).toBe(0);
    expect(percentOfCents(5000, 10_000)).toBe(5000);
  });

  it("não estoura com valores grandes", () => {
    expect(percentOfCents(Number.MAX_SAFE_INTEGER, 10_000)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("recusa valor negativo e percentual inválido", () => {
    expect(() => percentOfCents(-1, 1500)).toThrow(/negativo/);
    expect(() => percentOfCents(100, 10_001)).toThrow(MoneyError);
  });
});

describe("divisão do pagamento (§10.6, D30–D32)", () => {
  it("bruto − taxa − comissão; o centavo residual fica com o criador", () => {
    expect(
      breakdownTransaction({ gross: 1990, providerFee: 99, commissionBasisPoints: 1500 }),
    ).toEqual({
      gross: 1990,
      providerFee: 99,
      commissionBasisPoints: 1500,
      commission: 298,
      creatorNet: 1593,
    });
  });

  it("a soma das partes é sempre o bruto", () => {
    for (const gross of [500, 999, 1990, 4990, 100_000]) {
      for (const providerFee of [0, 1, 49, 199]) {
        const parts = breakdownTransaction({ gross, providerFee, commissionBasisPoints: 1500 });
        expect(parts.providerFee + parts.commission + parts.creatorNet).toBe(gross);
      }
    }
  });

  it("recusa bruto não positivo, taxa negativa e líquido negativo", () => {
    expect(() =>
      breakdownTransaction({ gross: 0, providerFee: 0, commissionBasisPoints: 1500 }),
    ).toThrow(/positivo/);
    expect(() =>
      breakdownTransaction({ gross: 100, providerFee: -1, commissionBasisPoints: 1500 }),
    ).toThrow(/negativa/);
    expect(() =>
      breakdownTransaction({ gross: 100, providerFee: 90, commissionBasisPoints: 1500 }),
    ).toThrow(/maiores que o valor pago/);
    expect(() =>
      breakdownTransaction({ gross: 1.5, providerFee: 0, commissionBasisPoints: 1500 }),
    ).toThrow(MoneyError);
  });
});

describe("formatação e leitura em reais", () => {
  it("formata centavos no padrão brasileiro", () => {
    expect(formatBRL(123456).replace(/\s/g, " ")).toBe("R$ 1.234,56");
    expect(formatBRL(5).replace(/\s/g, " ")).toBe("R$ 0,05");
    expect(() => formatBRL(1.5)).toThrow(MoneyError);
  });

  it("lê valores digitados", () => {
    expect(parseBRLInput("19,90")).toBe(1990);
    expect(parseBRLInput("19,9")).toBe(1990);
    expect(parseBRLInput(" 50 ")).toBe(5000);
    expect(parseBRLInput("R$ 1.234,56")).toBe(123456);
    expect(parseBRLInput("1234,56")).toBe(123456);
    expect(parseBRLInput("0,05")).toBe(5);
  });

  it("recusa formatos fora do padrão", () => {
    for (const bad of [
      "",
      "abc",
      "-5",
      "1,234",
      "19.90",
      "1.23,00",
      "1,",
      ",5",
      "99999999999999999",
    ]) {
      expect(parseBRLInput(bad)).toBeNull();
    }
  });

  it("converte centavos para o campo de edição", () => {
    expect(centsToInput(1990)).toBe("19,90");
    expect(centsToInput(5)).toBe("0,05");
    expect(centsToInput(-105)).toBe("-1,05");
    expect(() => centsToInput(0.5)).toThrow(MoneyError);
  });
});

describe("percentual em pontos-base", () => {
  it("formata para exibir", () => {
    expect(formatBasisPoints(1500)).toBe("15%");
    expect(formatBasisPoints(1250)).toBe("12,5%");
    expect(formatBasisPoints(1)).toBe("0,01%");
    expect(formatBasisPoints(0)).toBe("0%");
    expect(formatBasisPoints(10_000)).toBe("100%");
    expect(() => formatBasisPoints(10_001)).toThrow(MoneyError);
  });

  it("lê o que a pessoa digita", () => {
    expect(parseBasisPointsInput("15")).toBe(1500);
    expect(parseBasisPointsInput(" 12,5 ")).toBe(1250);
    expect(parseBasisPointsInput("7,25 %")).toBe(725);
    expect(parseBasisPointsInput("0")).toBe(0);
    expect(parseBasisPointsInput("100")).toBe(10_000);
    for (const invalid of ["", "100,01", "101", "-1", "1,234", "12.5", "abc", "1,"]) {
      expect(parseBasisPointsInput(invalid)).toBeNull();
    }
  });

  it("volta para o campo de edição", () => {
    expect(basisPointsToInput(1500)).toBe("15");
    expect(basisPointsToInput(1250)).toBe("12,5");
    expect(basisPointsToInput(725)).toBe("7,25");
    expect(basisPointsToInput(5)).toBe("0,05");
    expect(() => basisPointsToInput(-1)).toThrow(MoneyError);
  });
});
