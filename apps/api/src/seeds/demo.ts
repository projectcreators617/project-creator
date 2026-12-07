/**
 * seed:demo — contas FICTÍCIAS para demonstração (PRODUCT_SPEC §16.2), marcadas com
 * isDemo = true e com "(demonstração)" no nome. Nunca roda em staging/produção.
 *
 * Contas (uma de cada papel) e, desde a Fase 2, criadores fictícios com perfil ativo,
 * verificação do sandbox e posts (demo-creators.ts). Planos, assinaturas e transações
 * sandbox entram na Fase 3. A senha vem do .env local (DEMO_PASSWORD), nunca do código.
 */
import type { Prisma, PrismaClient } from "@pc/db";
import { renderPostBody } from "../modules/posts/post-text.js";
import { DEMO_CREATORS, type DemoCreator, type DemoPlan } from "./demo-creators.js";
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
  /** Perfis de criador criados nesta execução (handles). */
  profiles: string[];
  /** Perfis demo que já existiam e ganharam planos nesta execução (handles). */
  plans: string[];
}

/** Perfil do criador de demonstração principal: em configuração, para testar o onboarding. */
export const DEMO_MAIN_CREATOR = {
  email: "creator@demo.local",
  handle: "demo_criador",
  publicName: "Criador (demo)",
} as const;

export async function seedDemo(
  prisma: PrismaClient,
  options: {
    appEnv: string;
    password: string | undefined;
    accounts?: readonly DemoAccount[];
    creators?: readonly DemoCreator[];
  },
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
  const creators = options.creators ?? (options.accounts ? [] : DEMO_CREATORS);
  const allAccounts = [...accounts, ...creators.map(creatorAccount)];
  for (const account of allAccounts) {
    const problem = checkPassword(password, account);
    if (problem) {
      throw new DemoSeedError(`DEMO_PASSWORD recusada: ${PASSWORD_POLICY_MESSAGES[problem]}`);
    }
  }

  const passwordHash = await hashPassword(password);
  const result: DemoSeedResult = { created: [], existing: [], profiles: [], plans: [] };
  for (const account of allAccounts) {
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
        adminRoles: account.role === "ADMIN" ? ["MODERATOR"] : [],
        isDemo: true,
      },
    });
    result.created.push(account.email);
  }

  for (const creator of creators) {
    const user = await prisma.user.findUnique({ where: { email: creator.email } });
    // Conta real com o mesmo e-mail já foi recusada acima; perfil existente é preservado.
    if (!user?.isDemo) continue;
    const existing = await prisma.creatorProfile.findUnique({
      where: { userId: user.id },
      select: { id: true, _count: { select: { plans: true } } },
    });
    if (existing) {
      // Perfis demo criados antes da Fase 3 ganham os planos uma única vez.
      if (existing._count.plans === 0 && creator.plans.length > 0) {
        await prisma.$transaction((tx) => createDemoPlans(tx, existing.id, creator.plans));
        result.plans.push(creator.handle);
      }
      continue;
    }
    await createDemoCreator(prisma, user.id, creator);
    result.profiles.push(creator.handle);
  }

  if (!options.accounts) {
    const main = await ensureMainCreatorProfile(prisma);
    if (main) result.profiles.push(main);
  }
  return result;
}

function creatorAccount(creator: DemoCreator): DemoAccount {
  return { email: creator.email, displayName: creator.displayName, role: "CREATOR" };
}

/** Criador ativo: verificação aprovada pelo sandbox (identificada como tal), posts e planos. */
async function createDemoCreator(
  prisma: PrismaClient,
  userId: string,
  creator: DemoCreator,
): Promise<void> {
  const categories = await prisma.category.findMany({
    where: { slug: { in: creator.categorySlugs } },
  });
  const now = Date.now();
  await prisma.$transaction(async (tx) => {
    const profile = await tx.creatorProfile.create({
      data: {
        userId,
        handle: creator.handle,
        publicName: creator.publicName,
        bio: creator.bio,
        status: "ACTIVE",
        kycApprovedAt: new Date(now),
        categories: { create: categories.map((category) => ({ categoryId: category.id })) },
      },
    });
    await tx.kycVerification.create({
      data: {
        creatorId: profile.id,
        provider: "sandbox",
        providerReference: `sbx_demo_${creator.handle}`,
        status: "APPROVED",
        decidedAt: new Date(now),
      },
    });
    for (const post of creator.posts) {
      await tx.post.create({
        data: {
          creatorId: profile.id,
          title: post.title,
          bodySource: post.body,
          bodyHtml: renderPostBody(post.body),
          visibility: post.visibility,
          previewTitle: post.visibility === "PUBLIC" ? null : post.title,
          previewText: post.previewText ?? null,
          status: "PUBLISHED",
          publishedAt: new Date(now - post.daysAgo * 24 * 60 * 60 * 1000),
        },
      });
    }
    await createDemoPlans(tx, profile.id, creator.plans);
  });
}

async function createDemoPlans(
  tx: Prisma.TransactionClient,
  creatorId: string,
  plans: readonly DemoPlan[],
): Promise<void> {
  for (const [position, plan] of plans.entries()) {
    await tx.plan.create({
      data: {
        creatorId,
        name: plan.name,
        description: plan.description,
        benefits: plan.benefits,
        position,
        prices: { create: { amountCents: plan.priceCents } },
      },
    });
  }
}

/** O criador principal precisa de perfil para o painel abrir (em configuração). */
async function ensureMainCreatorProfile(prisma: PrismaClient): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { email: DEMO_MAIN_CREATOR.email } });
  if (!user?.isDemo || user.role !== "CREATOR") return null;
  if (await prisma.creatorProfile.findUnique({ where: { userId: user.id } })) return null;
  await prisma.creatorProfile.create({
    data: {
      userId: user.id,
      handle: DEMO_MAIN_CREATOR.handle,
      publicName: DEMO_MAIN_CREATOR.publicName,
    },
  });
  return DEMO_MAIN_CREATOR.handle;
}
