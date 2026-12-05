/**
 * Datas digitadas pelo criador (campo datetime-local) são lidas no horário de Brasília,
 * o mesmo das datas exibidas (lib/format.ts). O Brasil não tem horário de verão desde
 * 2019 (Decreto 9.772/2019), então o deslocamento é fixo: UTC−03:00.
 */
const OFFSET = "-03:00";
const OFFSET_MS = 3 * 3_600_000;

/** "2026-12-24T18:30" (Brasília) → ISO em UTC. null se o texto não for uma data válida. */
export function brasiliaInputToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00${OFFSET}`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** ISO → valor para o campo datetime-local, no horário de Brasília. */
export function isoToBrasiliaInput(iso: string): string {
  return new Date(new Date(iso).getTime() - OFFSET_MS).toISOString().slice(0, 16);
}
