/**
 * Varredura de material de abuso sexual infantil por correspondência de hash (§15.1, D67).
 * O provedor real será escolhido na Fase 6; até lá, a implementação sandbox compara o
 * SHA-256 com uma lista local (usada nos testes para simular uma correspondência).
 */
export interface CsamScanResult {
  match: boolean;
  /** Identificador da verificação no provedor (para auditoria). */
  reference: string;
}

export interface CsamScanProvider {
  readonly name: string;
  scan(input: { sha256: string; mimeType: string }): Promise<CsamScanResult>;
}

export class SandboxCsamScanProvider implements CsamScanProvider {
  readonly name = "sandbox";

  constructor(private readonly blockedHashes: ReadonlySet<string> = new Set()) {}

  async scan(input: { sha256: string }): Promise<CsamScanResult> {
    return {
      match: this.blockedHashes.has(input.sha256),
      reference: `sandbox-${input.sha256.slice(0, 16)}`,
    };
  }
}
