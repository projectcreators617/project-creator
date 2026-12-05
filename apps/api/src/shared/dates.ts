/** Fuso da plataforma (PRODUCT_SPEC §1, §3.3). Datas são gravadas em UTC; exibição e regras de calendário usam este fuso. */
export const PLATFORM_TIME_ZONE = "America/Sao_Paulo";

/** Data de hoje (AAAA-MM-DD) no fuso de São Paulo. */
export function todayInSaoPaulo(now: Date = new Date()): string {
  // "en-CA" formata como AAAA-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: PLATFORM_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 3_600_000);
}
