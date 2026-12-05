/**
 * seed:demo — contas FICTÍCIAS para demonstração (PRODUCT_SPEC §16.2), marcadas com
 * isDemo = true e com "(demonstração)" no nome. Nunca roda em staging/produção.
 *
 * Fase 1A: só existem contas (uma de cada papel). Criadores com planos e posts,
 * assinaturas e transações sandbox entram no seed quando esses módulos existirem
 * (Fases 2 e 3). A senha vem do .env local (DEMO_PASSWORD), nunca do código.
 */
import type { PrismaClient } from "@pc/db";
import {
  checkPassword,
  PASSWORD_POLICY_MESSAGES,
} from "../modules/auth/password-policy/password-policy.js";
import { hashPassword } from "../shared/security/password.js";

type Role = "USER" | "CREATOR" | "ADMIN" | "SUPER_ADMIN";

export interface DemoAccount {
  email: string;
  displayName: string;
  role: Role;
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { email: "user@demo.local", displayName: "Assinante (demonstração)", role: "USER" },
  { email: "creator@demo.local", displayName: "Criador (demonstração)", role: "CREATOR" },
  { email: "admin@demo.local", displayName: "Administração (demonstração)", role: "ADMIN" },
  {
    email: "superadmin@demo.local",
    displayName: "Superadministração (demonstração)",
    role: "SUPER_ADMIN",
  },
];

export class DemoSeedError extends Error {
  override name = "DemoSeedError";
}

export interface DemoSeedResult {
  created: string[];
  existing: string[];
}

export async function seedDemo(
  prisma: PrismaClient,
  options: { appEnv: string; password: string | undefined; accounts?: readonly DemoAccount[] },
): Promise<DemoSeedResult> {
  if (options.appEnv !== "local" && options.appEnv !== "test") {
    throw new DemoSeedError(
      `seed:demo só roda nos ambientes local e test (APP_ENV=${options.appEnv}). Dados fictícios nunca vão para staging ou produção.`,
    );
  }
  const password = options.password ?? "";
  if (!password) {
    throw new DemoSeedError("DEMO_PASSWORD não definida no .env. Rode `pnpm setup:env`.");
  }

  const accounts = options.accounts ?? DEMO_ACCOUNTS;
  for (const account of accounts) {
    const problem = checkPassword(password, account);
    if (problem) {
      throw new DemoSeedError(`DEMO_PASSWORD recusada: ${PASSWORD_POLICY_MESSAGES[problem]}`);
    }
  }

  const passwordHash = await hashPassword(password);
  const result: DemoSeedResult = { created: [], existing: [] };
  for (const account of accounts) {
    const found = await prisma.user.findUnique({
      where: { email: account.email },
      select: { isDemo: true },
    });
    if (found) {
      // Idempotente; e nunca mexe numa conta real que por acaso tenha o mesmo e-mail.
      if (!found.isDemo) {
        throw new DemoSeedError(
          `${account.email} já existe e NÃO é de demonstração: nada foi alterado.`,
        );
      }
      result.existing.push(account.email);
      continue;
    }
    await prisma.user.create({
      data: {
        email: account.email,
        passwordHash,
        displayName: account.displayName,
        birthDate: new Date("1990-01-01T00:00:00Z"),
        emailVerifiedAt: new Date(),
        role: account.role,
        isDemo: true,
      },
    });
    result.created.push(account.email);
  }
  return result;
}
