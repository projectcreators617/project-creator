import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient, type PrismaClient } from "@pc/db";
import { prepareTestDatabase, uniqueEmail } from "@pc/db/testing";
import { verifyPassword } from "../shared/security/password.js";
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
    expect(again).toEqual({ created: [], existing: list.map((a) => a.email) });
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
});
