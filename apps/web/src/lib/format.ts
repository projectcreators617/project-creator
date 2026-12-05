/**
 * Formatação para exibição no padrão brasileiro (PRODUCT_SPEC §5.4). Valores em dinheiro
 * chegam sempre em centavos inteiros (regra inegociável 3); aqui só viram texto.
 */
const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** 1990 → "R$ 19,90". Recusa valores que não sejam centavos inteiros. */
export function formatBRL(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    throw new TypeError(`Valor em centavos deve ser inteiro: ${String(cents)}`);
  }
  // Divisão só para exibir: Intl arredonda para 2 casas, e centavos inteiros não perdem precisão.
  return BRL.format(cents / 100);
}

const DATE = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "America/Sao_Paulo",
});

const DATE_TIME = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

/** "05/12/2026", no fuso de Brasília. */
export function formatDate(value: Date | string): string {
  return DATE.format(new Date(value));
}

/** "05/12/2026, 14:30", no fuso de Brasília. */
export function formatDateTime(value: Date | string): string {
  return DATE_TIME.format(new Date(value));
}

const INTEGER = new Intl.NumberFormat("pt-BR");

/** 12345 → "12.345". */
export function formatNumber(value: number): string {
  return INTEGER.format(value);
}
