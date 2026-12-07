/**
 * Assinaturas de demonstração (seed:demo, Fase 3): a conta de assinante fictícia assina os
 * primeiros criadores fictícios pelo cartão de teste do simulador, pelo mesmo caminho do
 * checkout real. Assim cobrança, ledger, métricas e "Minhas assinaturas" ficam com dados
 * coerentes. Tudo é sandbox (isTest) e só existe nos ambientes local e test.
 */
import type { PrismaClient } from "@pc/db";
import type { PaymentProvider } from "../providers/payments/index.js";
import { SANDBOX_CARD_TOKENS } from "../providers/payments/sandbox-payment-provider.js";
import type { AuthContext } from "../modules/auth/auth.plugin.js";
import { startCheckout } from "../modules/subscriptions/subscriptions.service.js";
import { DEMO_CREATORS } from "./demo-creators.js";

export const DEMO_SUBSCRIBER_EMAIL = "user@demo.local";
const DEMO_SUBSCRIPTIONS = 3;

export async function seedDemoSubscriptions(
  prisma: PrismaClient,
  provider: PaymentProvider,
): Promise<string[]> {
  if (!provider.sandbox) throw new Error("Assinaturas de demonstração só no simulador.");
  const user = await prisma.user.findUnique({ where: { email: DEMO_SUBSCRIBER_EMAIL } });
  if (!user?.isDemo) return [];
  // Sessão de sistema só com o que o checkout usa: quem assina.
  const auth: AuthContext = {
    sessionId: "seed-demo",
    userId: user.id,
    expiresAt: new Date(),
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      adminRoles: user.adminRoles,
      emailVerifiedAt: user.emailVerifiedAt,
      twoFactorEnabled: false,
    },
  };
  const meta = { ipAddress: null, userAgent: "seed:demo", requestId: null };
  const done: string[] = [];
  for (const creator of DEMO_CREATORS.slice(0, DEMO_SUBSCRIPTIONS)) {
    const profile = await prisma.creatorProfile.findUnique({
      where: { handle: creator.handle },
      select: {
        id: true,
        plans: { where: { status: "ACTIVE" }, orderBy: { position: "asc" }, take: 1 },
      },
    });
    const plan = profile?.plans[0];
    if (!profile || !plan) continue;
    const existing = await prisma.subscription.count({
      where: { subscriberUserId: user.id, creatorId: profile.id },
    });
    if (existing > 0) continue; // idempotente
    await startCheckout(
      { prisma, provider },
      auth,
      { planId: plan.id, method: "CARD", cardToken: SANDBOX_CARD_TOKENS.approve },
      meta,
    );
    done.push(creator.handle);
  }
  return done;
}
