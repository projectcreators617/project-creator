// Executável do seed:demo (pnpm db:seed:demo). A lógica fica em demo.ts (testada).
import { createPrismaClient } from "@pc/db";
import { createPaymentProvider } from "../providers/payments/index.js";
import { DemoSeedError, seedDemo } from "./demo.js";
import { seedDemoSubscriptions } from "./demo-subscriptions.js";

const url = process.env["DATABASE_URL"];
if (!url) throw new Error("DATABASE_URL não definida (veja .env.example).");

const prisma = createPrismaClient(url);
try {
  const result = await seedDemo(prisma, {
    appEnv: process.env["APP_ENV"] ?? "",
    password: process.env["DEMO_PASSWORD"],
  });
  const log = (message: string) => process.stdout.write(`[seed:demo] ${message}\n`);
  if (result.created.length) log(`contas criadas: ${result.created.join(", ")}`);
  if (result.existing.length) log(`já existiam (preservadas): ${result.existing.join(", ")}`);
  if (result.profiles.length) log(`perfis de criador criados: ${result.profiles.join(", ")}`);
  if (result.plans.length) log(`planos adicionados a: ${result.plans.join(", ")}`);
  // Assinaturas de demonstração pelo simulador de pagamentos (sandbox).
  const webhookSecret = process.env["PAYMENTS_SANDBOX_WEBHOOK_SECRET"] ?? "";
  if (webhookSecret) {
    const provider = createPaymentProvider(
      { PAYMENTS_MODE: "sandbox", PAYMENTS_SANDBOX_WEBHOOK_SECRET: webhookSecret },
      prisma,
    );
    const subscribed = await seedDemoSubscriptions(prisma, provider);
    if (subscribed.length) log(`assinaturas de demonstração: ${subscribed.join(", ")}`);
  }
  log("senha: a de DEMO_PASSWORD no seu .env. Contas marcadas como demonstração.");
} catch (error) {
  if (!(error instanceof DemoSeedError)) throw error;
  process.stderr.write(`[seed:demo] ${error.message}\n`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
