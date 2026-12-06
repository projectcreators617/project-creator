/**
 * Utilitário único de dinheiro (PRODUCT_SPEC §10.5). Todo valor é centavo inteiro de real;
 * nunca ponto flutuante. Percentuais em pontos-base (1 bp = 0,01%; 1500 bp = 15%), também
 * inteiros. As contas usam BigInt por dentro, para nenhum produto intermediário perder
 * precisão.
 */

export const CURRENCY = "BRL" as const;
export type Currency = typeof CURRENCY;

/** 100% em pontos-base. */
export const BASIS_POINTS_TOTAL = 10_000;

export class MoneyError extends Error {
  override name = "MoneyError";
}

/** Garante centavos inteiros e seguros; devolve o próprio valor. */
export function assertCents(value: number, label = "valor"): number {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${label} deve ser um número inteiro de centavos: ${String(value)}`);
  }
  return value;
}

/** Pontos-base entre 0 e 100%. */
export function assertBasisPoints(value: number, label = "percentual"): number {
  if (!Number.isInteger(value) || value < 0 || value > BASIS_POINTS_TOTAL) {
    throw new MoneyError(`${label} deve estar entre 0 e ${BASIS_POINTS_TOTAL} pontos-base.`);
  }
  return value;
}

function toSafeNumber(value: bigint, label: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new MoneyError(`${label} fora do limite seguro.`);
  }
  return Number(value);
}

export function addCents(...values: number[]): number {
  let total = 0n;
  for (const value of values) total += BigInt(assertCents(value));
  return toSafeNumber(total, "soma");
}

export function subtractCents(from: number, value: number): number {
  return toSafeNumber(BigInt(assertCents(from)) - BigInt(assertCents(value)), "diferença");
}

/**
 * Parte percentual de um valor, arredondada PARA BAIXO (D32): o centavo residual fica com
 * quem recebe o restante. Só para valores não negativos.
 */
export function percentOfCents(cents: number, basisPoints: number): number {
  if (assertCents(cents) < 0) throw new MoneyError("valor não pode ser negativo.");
  assertBasisPoints(basisPoints);
  return toSafeNumber(
    (BigInt(cents) * BigInt(basisPoints)) / BigInt(BASIS_POINTS_TOTAL),
    "percentual",
  );
}

export interface TransactionBreakdown {
  /** Valor pago pelo assinante. */
  gross: number;
  /** Taxa real informada pelo provedor. */
  providerFee: number;
  /** Percentual de comissão vigente, gravado junto (pontos-base). */
  commissionBasisPoints: number;
  /** Comissão da plataforma: percentual sobre o bruto, arredondado para baixo (D30, D32). */
  commission: number;
  /** Líquido do criador: bruto − taxa − comissão (D31). */
  creatorNet: number;
}

/**
 * Divisão de um pagamento confirmado (§10.6). A taxa do provedor sai do valor do criador
 * (D31). Se taxa e comissão passarem do bruto, recusa: isso nunca deveria acontecer com os
 * limites de preço (D37) e exige análise, não um líquido negativo silencioso.
 */
export function breakdownTransaction(input: {
  gross: number;
  providerFee: number;
  commissionBasisPoints: number;
}): TransactionBreakdown {
  const gross = assertCents(input.gross, "bruto");
  const providerFee = assertCents(input.providerFee, "taxa do provedor");
  if (gross <= 0) throw new MoneyError("bruto deve ser positivo.");
  if (providerFee < 0) throw new MoneyError("taxa do provedor não pode ser negativa.");
  const commission = percentOfCents(gross, input.commissionBasisPoints);
  const creatorNet = subtractCents(subtractCents(gross, providerFee), commission);
  if (creatorNet < 0) {
    throw new MoneyError("taxa e comissão maiores que o valor pago.");
  }
  return {
    gross,
    providerFee,
    commissionBasisPoints: input.commissionBasisPoints,
    commission,
    creatorNet,
  };
}

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: CURRENCY });

/** "R$ 1.234,56" a partir de centavos inteiros. */
export function formatBRL(cents: number): string {
  assertCents(cents);
  // Divisão só para exibir: Intl arredonda para 2 casas, e centavos inteiros não perdem precisão.
  return BRL.format(cents / 100);
}

/**
 * Lê um valor digitado em reais ("19,90", "1.234,5", "50") e devolve centavos. Recusa
 * sinais, mais de duas casas e separadores fora do padrão brasileiro. Devolve null se o
 * texto não for um valor válido.
 */
export function parseBRLInput(text: string): number | null {
  const value = text.trim().replace(/^R\$\s*/, "");
  const match = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(value);
  if (!match) return null;
  const [, reais = "", decimals = ""] = match;
  const cents = BigInt(reais.replaceAll(".", "")) * 100n + BigInt(decimals.padEnd(2, "0") || "0");
  return cents > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(cents);
}

/** "19,90" para preencher um campo de edição (sem "R$" e sem separador de milhar). */
export function centsToInput(cents: number): string {
  assertCents(cents);
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

const PERCENT = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

/** "15%", "12,5%" ou "0,01%" a partir de pontos-base (1500 = 15%). */
export function formatBasisPoints(basisPoints: number): string {
  assertBasisPoints(basisPoints);
  // Divisão só para exibir: pontos-base inteiros têm no máximo duas casas em percentual.
  return `${PERCENT.format(basisPoints / 100)}%`;
}

/**
 * Lê um percentual digitado ("15", "12,5", "7,25 %") e devolve pontos-base (0 a 10000).
 * Recusa mais de duas casas, sinais e valores acima de 100%. Devolve null se inválido.
 */
export function parseBasisPointsInput(text: string): number | null {
  const match = /^(\d{1,3})(?:,(\d{1,2}))?\s*%?$/.exec(text.trim());
  if (!match) return null;
  const [, whole = "", decimals = ""] = match;
  const basisPoints = Number(whole) * 100 + Number(decimals.padEnd(2, "0") || "0");
  return basisPoints > BASIS_POINTS_TOTAL ? null : basisPoints;
}

/** "12,5" para preencher um campo de edição de percentual. */
export function basisPointsToInput(basisPoints: number): string {
  assertBasisPoints(basisPoints);
  const whole = Math.trunc(basisPoints / 100);
  const decimals = String(basisPoints % 100)
    .padStart(2, "0")
    .replace(/0+$/, "");
  return decimals ? `${whole},${decimals}` : String(whole);
}
