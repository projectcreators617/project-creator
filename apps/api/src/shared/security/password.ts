import { hash, verify, parseOptions, type Algorithm } from "@node-rs/argon2";

/**
 * Hash de senha com argon2id (PRODUCT_SPEC §6.2).
 * Parâmetros: recomendação mínima da OWASP para argon2id (19 MiB, 2 iterações, 1 thread).
 */
const ARGON2ID = 2 as Algorithm; // Algorithm.Argon2id (const enum não acessível com isolatedModules)

export const PASSWORD_HASH_PARAMS = Object.freeze({
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
});

export function hashPassword(password: string): Promise<string> {
  return hash(password, PASSWORD_HASH_PARAMS);
}

/** Nunca lança por hash malformado: devolve false (falha de login, não erro 500). */
export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    // Hash corrompido/inválido equivale a senha incorreta; o motivo não deve vazar ao cliente.
    return false;
  }
}

/** true se o hash foi gerado com parâmetros mais fracos que os atuais (rehash no próximo login). */
export function passwordNeedsRehash(passwordHash: string): boolean {
  try {
    const current = parseOptions(passwordHash);
    return (
      current.algorithm !== PASSWORD_HASH_PARAMS.algorithm ||
      current.memoryCost < PASSWORD_HASH_PARAMS.memoryCost ||
      current.timeCost < PASSWORD_HASH_PARAMS.timeCost
    );
  } catch {
    return true;
  }
}

/**
 * Hash fixo usado para gastar o mesmo tempo quando o e-mail não existe no login,
 * evitando descobrir contas pelo tempo de resposta.
 */
let dummyHash: Promise<string> | undefined;
export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hashPassword("senha-ficticia-para-tempo-constante");
  return dummyHash;
}
