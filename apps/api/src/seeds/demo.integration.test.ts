import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@pc/db";
import { prepareTestDatabase, uniqueEmail } from "@pc/db/testing";
import { planInputSchema } from "@pc/contracts";
import { getFinanceParameters } from "../modules/settings/settings.service.js";
import { verifyPassword } from "../shared/security/password.js";
import { DEMO_CREATORS, type DemoCreator } from "./demo-creators.js";
import { DEMO_ACCOUNTS, DemoSeedError, seedDemo, type DemoAccount } from "./demo.js";

const PASSWORD = "Demo-senha-forte-73";
let prisma: PrismaClient;

beforeAll(() => {
  prisma = createPrismaClient(prepareTestDatabase());
});
afterAll(async () => {
  await prisma.$disconnect();
});

function accounts(): DemoAccount[] {
  return [
    { email: uniqueEmail("demo-user"), displayName: "Assinante (demonstração)", role: "USER" },
    {
      email: uniqueEmail("demo-admin"),
      displayName: "Administração (demonstração)",
      role: "ADMIN",
    },
  ];
}

describe("seed:demo", () => {
  it("tem uma conta de cada papel, todas em @demo.local e marcadas no nome", () => {
    expect(DEMO_ACCOUNTS.map((a) => a.role).sort()).toEqual(
      ["ADMIN", "CREATOR", "SUPER_ADMIN", "USER"].sort(),
    );
    for (const account of DEMO_ACCOUNTS) {
      expect(account.email).toMatch(/@demo\.local$/);
      expect(account.displayName).toContain("(demonstração)");
    }
  });

  it("cria contas marcadas como demonstração, com e-mail confirmado e senha do .env", async () => {
    const list = accounts();
    const result = await seedDemo(prisma, { appEnv: "test", password: PASSWORD, accounts: list });
    expect(result.created).toEqual(list.map((a) => a.email));

    const users = await prisma.user.findMany({ where: { email: { in: result.created } } });
    expect(users).toHaveLength(2);
    for (const user of users) {
      expect(user.isDemo).toBe(true);
      expect(user.emailVerifiedAt).not.toBeNull();
      expect(user.passwordHash).not.toContain(PASSWORD);
      expect(await verifyPassword(user.passwordHash, PASSWORD)).toBe(true);
    }
  });

  it("é idempotente: rodar de novo preserva o que existe", async () => {
    const list = accounts();
    await seedDemo(prisma, { appEnv: "local", password: PASSWORD, accounts: list });
    const again = await seedDemo(prisma, { appEnv: "local", password: PASSWORD, accounts: list });
    expect(again).toEqual({
      created: [],
      existing: list.map((a) => a.email),
      profiles: [],
      plans: [],
    });
  });

  it.each(["staging", "production", ""])("recusa APP_ENV=%s", async (appEnv) => {
    await expect(
      seedDemo(prisma, { appEnv, password: PASSWORD, accounts: accounts() }),
    ).rejects.toThrow(DemoSeedError);
  });

  it("recusa senha ausente ou fraca, sem criar nada", async () => {
    const list = accounts();
    await expect(
      seedDemo(prisma, { appEnv: "test", password: undefined, accounts: list }),
    ).rejects.toThrow(/DEMO_PASSWORD não definida/);
    await expect(
      seedDemo(prisma, { appEnv: "test", password: "aaaaabbbbbb", accounts: list }),
    ).rejects.toThrow(/DEMO_PASSWORD recusada/);
    expect(await prisma.user.count({ where: { email: { in: list.map((a) => a.email) } } })).toBe(0);
  });

  it("nunca altera uma conta real com o mesmo e-mail", async () => {
    const [account] = accounts();
    if (!account) throw new Error("lista vazia");
    await prisma.user.create({
      data: {
        email: account.email,
        passwordHash: "hash-real",
        displayName: "Pessoa Real",
        birthDate: new Date("1985-01-01T00:00:00Z"),
      },
    });
    await expect(
      seedDemo(prisma, { appEnv: "test", password: PASSWORD, accounts: [account] }),
    ).rejects.toThrow(/NÃO é de demonstração/);
    const real = await prisma.user.findUniqueOrThrow({ where: { email: account.email } });
    expect(real).toMatchObject({
      isDemo: false,
      passwordHash: "hash-real",
      displayName: "Pessoa Real",
    });
  });

  it("tem 10 criadores fictícios marcados, com handles válidos e categorias do seed base", async () => {
    expect(DEMO_CREATORS).toHaveLength(10);
    const finance = await getFinanceParameters(prisma);
    expect(new Set(DEMO_CREATORS.map((c) => c.handle)).size).toBe(10);
    const slugs = new Set((await prisma.category.findMany()).map((c) => c.slug));
    for (const creator of DEMO_CREATORS) {
      expect(creator.email).toMatch(/@demo\.local$/);
      expect(creator.handle).toMatch(/^demo_[a-z0-9_]{1,25}$/);
      expect(creator.publicName).toContain("(demo)");
      expect(creator.bio).toContain("fictício");
      for (const slug of creator.categorySlugs) expect(slugs.has(slug)).toBe(true);
      expect(creator.posts.some((post) => post.visibility === "ALL_SUBSCRIBERS")).toBe(true);
      expect(creator.plans.length).toBeGreaterThan(0);
      for (const plan of creator.plans) {
        expect(planInputSchema.safeParse(plan).success).toBe(true);
        expect(plan.priceCents).toBeGreaterThanOrEqual(finance.planPriceMinCents);
        expect(plan.priceCents).toBeLessThanOrEqual(finance.planPriceMaxCents);
      }
    }
  });

  it("cria criador ativo, com verificação do sandbox e posts, sem duplicar ao rodar de novo", async () => {
    const [template] = DEMO_CREATORS;
    if (!template) throw new Error("lista vazia");
    const suffix = Math.random().toString(36).slice(2, 8);
    const creator: DemoCreator = {
      ...template,
      email: uniqueEmail("demo-criador"),
      handle: `demo_t${suffix}`,
    };
    const options = { appEnv: "test", password: PASSWORD, accounts: [], creators: [creator] };
    const first = await seedDemo(prisma, options);
    expect(first.profiles).toEqual([creator.handle]);

    const profile = await prisma.creatorProfile.findUniqueOrThrow({
      where: { handle: creator.handle },
      include: {
        posts: true,
        kycVerifications: true,
        user: true,
        categories: true,
        plans: { include: { prices: true }, orderBy: { position: "asc" } },
      },
    });
    expect(profile.user).toMatchObject({ isDemo: true, role: "CREATOR" });
    expect(profile.status).toBe("ACTIVE");
    expect(profile.kycApprovedAt).not.toBeNull();
    expect(profile.kycVerifications).toEqual([
      expect.objectContaining({ provider: "sandbox", status: "APPROVED" }),
    ]);
    expect(profile.categories).toHaveLength(creator.categorySlugs.length);
    expect(profile.posts).toHaveLength(3);
    for (const post of profile.posts) {
      expect(post.status).toBe("PUBLISHED");
      expect(post.bodyHtml).toContain("<p>");
    }
    const exclusive = profile.posts.find((post) => post.visibility === "ALL_SUBSCRIBERS");
    expect(exclusive?.previewText).toBeTruthy();

    expect(profile.plans.map((plan) => plan.name)).toEqual(creator.plans.map((plan) => plan.name));
    for (const [index, plan] of profile.plans.entries()) {
      expect(plan.status).toBe("ACTIVE");
      expect(plan.prices.map((price) => price.amountCents)).toEqual([
        creator.plans[index]?.priceCents,
      ]);
    }

    const again = await seedDemo(prisma, options);
    expect(again.profiles).toEqual([]);
    expect(await prisma.post.count({ where: { creatorId: profile.id } })).toBe(3);
    expect(await prisma.plan.count({ where: { creatorId: profile.id } })).toBe(
      creator.plans.length,
    );
    expect(again.plans).toEqual([]);
  });

  it("adiciona planos uma vez a perfil demo criado antes da Fase 3", async () => {
    const [template] = DEMO_CREATORS;
    if (!template) throw new Error("lista vazia");
    const suffix = Math.random().toString(36).slice(2, 8);
    const creator: DemoCreator = {
      ...template,
      email: uniqueEmail("demo-antigo"),
      handle: `demo_a${suffix}`,
    };
    const options = { appEnv: "test", password: PASSWORD, accounts: [], creators: [creator] };
    await seedDemo(prisma, { ...options, creators: [{ ...creator, plans: [] }] });
    const profile = await prisma.creatorProfile.findUniqueOrThrow({
      where: { handle: creator.handle },
    });
    expect(await prisma.plan.count({ where: { creatorId: profile.id } })).toBe(0);

    const backfill = await seedDemo(prisma, options);
    expect(backfill.plans).toEqual([creator.handle]);
    expect(await prisma.plan.count({ where: { creatorId: profile.id } })).toBe(
      creator.plans.length,
    );
    const again = await seedDemo(prisma, options);
    expect(again.plans).toEqual([]);
  });
});

describe("assinaturas de demonstração (Fase 3)", () => {
  it("a conta de assinante fictícia assina três criadores fictícios pelo simulador, uma vez só", async () => {
    const { SandboxPaymentProvider } =
      await import("../providers/payments/sandbox-payment-provider.js");
    const { seedDemoSubscriptions, DEMO_SUBSCRIBER_EMAIL } =
      await import("./demo-subscriptions.js");
    await seedDemo(prisma, { appEnv: "test", password: PASSWORD });
    const provider = new SandboxPaymentProvider(prisma, "segredo-de-teste-do-simulador-123", null);
    const user = await prisma.user.findUniqueOrThrow({ where: { email: DEMO_SUBSCRIBER_EMAIL } });
    const before = await prisma.subscription.count({ where: { subscriberUserId: user.id } });
    await seedDemoSubscriptions(prisma, provider);
    await seedDemoSubscriptions(prisma, provider);
    const subs = await prisma.subscription.findMany({
      where: { subscriberUserId: user.id },
      include: { payments: true },
    });
    expect(subs.length).toBe(Math.max(before, 3));
    for (const sub of subs) {
      expect(sub.status).toBe("ACTIVE");
      expect(sub.isTest).toBe(true);
      expect(sub.payments.every((p) => p.isTest && p.status === "CONFIRMED")).toBe(true);
    }
  });
});
