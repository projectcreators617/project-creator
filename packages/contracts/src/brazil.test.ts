import { describe, expect, it } from "vitest";
import {
  isValidCnpj,
  isValidCpf,
  maskCnpj,
  maskCpf,
  normalizeBrPhone,
  normalizePixKey,
} from "./brazil.js";

describe("CPF", () => {
  it("aceita CPF válido com e sem pontuação", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("52998224725")).toBe(true);
  });

  it("recusa dígito errado, repetidos, tamanho errado e letras", () => {
    for (const bad of [
      "529.982.247-24",
      "111.111.111-11",
      "5299822472",
      "529982247250",
      "5299822472a",
      "",
    ]) {
      expect(isValidCpf(bad)).toBe(false);
    }
  });

  it("mascara o documento", () => {
    expect(maskCpf("529.982.247-25")).toBe("***.982.247-**");
    expect(maskCpf("123")).toBe("***.***.***-**");
  });
});

describe("CNPJ", () => {
  it("aceita CNPJ numérico", () => {
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11222333000181")).toBe(true);
  });

  it("aceita CNPJ alfanumérico (exemplo da Receita Federal) em maiúsculas ou minúsculas", () => {
    expect(isValidCnpj("12.ABC.345/01DE-35")).toBe(true);
    expect(isValidCnpj("12abc34501de35")).toBe(true);
  });

  it("recusa dígito errado, letra no dígito verificador, repetidos e símbolos", () => {
    for (const bad of [
      "11.222.333/0001-82",
      "12.ABC.345/01DE-36",
      "12ABC34501DE3A",
      "00000000000000",
      "11.222.333/0001-8",
      "11*222333000181",
      "",
    ]) {
      expect(isValidCnpj(bad)).toBe(false);
    }
  });

  it("mascara o documento", () => {
    expect(maskCnpj("11.222.333/0001-81")).toBe("**.222.333/0001-**");
    expect(maskCnpj("1")).toBe("**.***.***/****-**");
  });
});

describe("telefone (E.164)", () => {
  it("normaliza celular e fixo", () => {
    expect(normalizeBrPhone("(11) 98765-4321")).toBe("+5511987654321");
    expect(normalizeBrPhone("+55 21 3456-7890")).toBe("+552134567890");
    expect(normalizeBrPhone("5511987654321")).toBe("+5511987654321");
  });

  it("recusa DDD inválido, número curto, outro país e letras", () => {
    for (const bad of [
      "(01) 98765-4321",
      "(20) 98765-4321",
      "11 9876-543",
      "+1 415 555 0100",
      "11 9876x4321",
      "11 18765-4321",
    ]) {
      expect(normalizeBrPhone(bad)).toBeNull();
    }
    expect(normalizeBrPhone("441198765432")).toBeNull();
  });
});

describe("chave Pix", () => {
  it("normaliza cada tipo", () => {
    expect(normalizePixKey("CPF", "529.982.247-25")).toBe("52998224725");
    expect(normalizePixKey("CNPJ", "12.abc.345/01de-35")).toBe("12ABC34501DE35");
    expect(normalizePixKey("EMAIL", " Ana@Exemplo.com ")).toBe("ana@exemplo.com");
    expect(normalizePixKey("PHONE", "(11) 98765-4321")).toBe("+5511987654321");
    expect(normalizePixKey("EVP", "123E4567-E89B-12D3-A456-426614174000")).toBe(
      "123e4567-e89b-12d3-a456-426614174000",
    );
  });

  it("recusa chave inválida para o tipo", () => {
    expect(normalizePixKey("CPF", "11.222.333/0001-81")).toBeNull();
    expect(normalizePixKey("CNPJ", "529.982.247-25")).toBeNull();
    expect(normalizePixKey("EMAIL", "sem-arroba")).toBeNull();
    expect(normalizePixKey("EMAIL", `${"a".repeat(70)}@exemplo.com`)).toBeNull();
    expect(normalizePixKey("PHONE", "(21) 3456-7890")).toBeNull(); // fixo não é chave de celular
    expect(normalizePixKey("EVP", "123")).toBeNull();
  });
});
