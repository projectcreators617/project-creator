/**
 * Verificação de idade dos usuários (§15.1, Lei 15.211/2025 — ECA Digital; D73 em aberto).
 *
 * A lei pede verificação confiável: autodeclaração não basta para conteúdo inadequado a
 * menores. O método (documento, estimativa facial, base de dados, carteira digital...) será
 * escolhido com o jurídico. Esta interface existe desde já para que o fluxo do produto não
 * dependa do fornecedor. A implementação sandbox só reconhece a data de nascimento declarada
 * no cadastro e devolve `method: "SELF_DECLARED"`, que NÃO deve ser tratada como confiável.
 */
export type AgeVerificationMethod = "SELF_DECLARED" | "DOCUMENT" | "FACIAL_ESTIMATION" | "OTHER";

export type AgeVerificationOutcome =
  /** Maior de 18 confirmado pelo método informado. */
  | "ADULT"
  /** Menor de 18: bloquear o acesso (§15.1). */
  | "MINOR"
  /** Não foi possível concluir (pessoa desistiu, imagem ruim...). */
  | "INCONCLUSIVE";

export interface AgeVerificationResult {
  outcome: AgeVerificationOutcome;
  method: AgeVerificationMethod;
  /** Só métodos aceitos pelo jurídico (D73) contam como verificação confiável. */
  reliable: boolean;
  /** Identificador no fornecedor, para auditoria. Nunca dados do documento. */
  reference: string;
  checkedAt: Date;
}

export interface AgeVerificationProvider {
  readonly name: string;
  /**
   * Verifica a idade da pessoa. Fornecedores reais costumam exigir uma etapa no navegador;
   * quando houver, esta interface ganha início e retorno (como no KycProvider).
   */
  verify(input: {
    userId: string;
    declaredBirthDate: Date;
    now?: Date;
  }): Promise<AgeVerificationResult>;
}

export const ADULT_AGE = 18;

/** Idade completa em anos na data informada (calendário UTC, como a data de nascimento). */
export function ageOn(birthDate: Date, on: Date): number {
  let age = on.getUTCFullYear() - birthDate.getUTCFullYear();
  const beforeBirthday =
    on.getUTCMonth() < birthDate.getUTCMonth() ||
    (on.getUTCMonth() === birthDate.getUTCMonth() && on.getUTCDate() < birthDate.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

/** Só a autodeclaração do cadastro: serve para desenvolvimento e testes, nunca como prova. */
export class SandboxAgeVerificationProvider implements AgeVerificationProvider {
  readonly name = "sandbox";

  async verify(input: {
    userId: string;
    declaredBirthDate: Date;
    now?: Date;
  }): Promise<AgeVerificationResult> {
    const now = input.now ?? new Date();
    return {
      outcome: ageOn(input.declaredBirthDate, now) >= ADULT_AGE ? "ADULT" : "MINOR",
      method: "SELF_DECLARED",
      reliable: false,
      reference: `sandbox-${input.userId}`,
      checkedAt: now,
    };
  }
}
