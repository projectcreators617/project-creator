/**
 * Verificação de identidade e idade do criador (§15.1, D66): documento + prova de vida no
 * provedor. A plataforma nunca recebe o documento: guarda só a referência e o resultado.
 * O resultado chega depois (no provedor real, por webhook assinado).
 */
import { randomUUID } from "node:crypto";
import type { Config } from "../../config/env.js";

export interface KycStart {
  /** Identificador da verificação no provedor. */
  reference: string;
  /** Página do provedor onde a pessoa envia documento e faz a prova de vida (null no sandbox). */
  nextUrl: string | null;
}

export interface KycProvider {
  readonly name: string;
  /** Simulação: resultado escolhido em tela, nunca vale como verificação real. */
  readonly sandbox: boolean;
  startVerification(input: { verificationId: string }): Promise<KycStart>;
}

/** Sandbox (D66, até o provedor real): nada sai do sistema; o resultado é simulado. */
export class SandboxKycProvider implements KycProvider {
  readonly name = "sandbox";
  readonly sandbox = true;

  startVerification(): Promise<KycStart> {
    return Promise.resolve({ reference: `sbx_${randomUUID()}`, nextUrl: null });
  }
}

export function createKycProvider(config: Pick<Config, "KYC_PROVIDER">): KycProvider {
  switch (config.KYC_PROVIDER) {
    case "sandbox":
      return new SandboxKycProvider();
  }
}
