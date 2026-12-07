/**
 * seed:base — dados mínimos de configuração, válidos em QUALQUER ambiente (PRODUCT_SPEC §16.2).
 * Idempotente: cria o que falta e NUNCA sobrescreve valores já existentes (podem ter sido
 * alterados pelo admin). A comissão tem tabela própria, com histórico (Fase 3).
 */
import type { Prisma, PrismaClient } from "../generated/prisma/client.js";

export const BASE_FEATURE_FLAGS = [
  {
    key: "adult_content",
    enabled: false,
    description:
      "Conteúdo adulto/explícito. PROIBIDO no MVP (D06); só pode ser ligado com parecer jurídico e aprovação do fundador.",
  },
  {
    key: "creator_open_signup",
    enabled: false,
    description:
      "Cadastro aberto de criadores. Desligado: entrada por convite ou candidatura aprovada (D07).",
  },
  {
    key: "signup_invite_only",
    enabled: false,
    description:
      "Cadastro só para e-mails convidados (lançamento controlado, Fase 6). Ligado e desligado pela administração.",
  },
  {
    key: "pix_automatic",
    enabled: false,
    description: "Pix Automático para renovações, quando o provedor suportar (D12).",
  },
] as const;

export const BASE_SETTINGS: { key: string; value: Prisma.InputJsonValue; description: string }[] = [
  {
    key: "legal.document_versions",
    value: { termsOfUse: "0-rascunho", privacyPolicy: "0-rascunho", contentPolicy: "0-rascunho" },
    description:
      "Versões vigentes dos documentos legais aceitos no cadastro (ConsentRecord). Rascunhos até o jurídico entregar (D70).",
  },
  {
    key: "creator.limits",
    value: { maxCategories: 3, maxLinks: 5, inviteTtlDays: 14 },
    description:
      "Limites do perfil de criador: categorias por perfil, links externos e validade do convite em dias.",
  },
  {
    key: "media.limits",
    value: {
      imageMaxBytes: 20 * 1024 * 1024,
      videoMaxBytes: 1024 * 1024 * 1024,
      imagesPerPost: 20,
      videosPerPost: 1,
      creatorQuotaBytes: 50 * 1024 * 1024 * 1024,
      uploadUrlTtlSeconds: 900,
      readUrlTtlSeconds: 300,
      pendingUploadMaxHours: 24,
    },
    description:
      "Mídia (§7.2, D64): tamanhos máximos, itens por post, cota por criador, validade das URLs assinadas (envio e leitura, em segundos) e prazo para limpar envios abandonados.",
  },
  {
    key: "payments.sandbox",
    value: {
      pixFeeBasisPoints: 99,
      pixFeeFixedCents: 0,
      cardFeeBasisPoints: 399,
      cardFeeFixedCents: 39,
    },
    description:
      "Taxas FICTÍCIAS do simulador de pagamentos (sandbox), só para testar a divisão de valores. Não são as taxas de nenhum provedor real (D39).",
  },
  {
    key: "moderation.parameters",
    value: { warningsAlertThreshold: 3, appealWindowDays: 14 },
    description:
      "Moderação provisória (§15.2): número de advertências que faz o painel recomendar a suspensão do criador. Prazo, em dias, para o criador contestar a retirada de um post. A decisão continua sendo da equipe.",
  },
  {
    key: "privacy.parameters",
    value: { exportCooldownHours: 24, exportRetentionDays: 7 },
    description:
      "Privacidade provisória (§14): intervalo mínimo entre pedidos de cópia dos dados e por quantos dias os arquivos ficam disponíveis antes de serem apagados.",
  },
  {
    key: "alerts.parameters",
    value: {
      windowMinutes: 60,
      webhookRejected: 5,
      webhookStuckMinutes: 15,
      failedJobs: 5,
      reconciliationIssues: 1,
      payoutFailures: 1,
      chargebacks: 3,
      criticalReports: 3,
    },
    description:
      "Alertas operacionais provisórios (§18): janela em minutos e quantos eventos (webhooks recusados ou parados, jobs com falha, divergências, repasses com falha, contestações no cartão, denúncias críticas) disparam um e-mail para a equipe.",
  },
  {
    key: "risk.parameters",
    value: {
      checkoutDeclinesPerHour: 5,
      alertCardDeclinesPerDay: 5,
      newAccountDays: 7,
      alertNewAccountSubscriptionsPerDay: 5,
      alertChargebackMinCount: 3,
      alertChargebackRateBasisPoints: 100,
    },
    description:
      "Antifraude básico provisório (§10.4): cartões recusados que bloqueiam o checkout por uma hora e limites que geram alerta para a administração (recusas, contas novas assinando o mesmo criador, taxa de contestação em pontos-base).",
  },
  {
    key: "plan.limits",
    value: { maxActivePlans: 5 },
    description: "Planos (D11): quantos planos ativos cada criador pode ter ao mesmo tempo.",
  },
  {
    key: "finance.parameters",
    value: {
      planPriceMinCents: 500,
      planPriceMaxCents: 100_000,
      balanceReleaseDays: 14,
      payoutMinCents: 5_000,
      payoutDetailsLockHours: 48,
      pastDueGraceDays: 3,
      pastDueKeepsAccess: true,
      pixRenewalLeadDays: 3,
      firstPaymentExpiryHours: 24,
      allowNegativeCreatorBalance: true,
      firstChargeRefundDays: 7,
      // Reembolso automático move dinheiro sem decisão humana: o padrão é só avisar a equipe.
      duplicatePaymentAction: "ALERT",
    },
    description:
      "Parâmetros financeiros provisórios (D33–D38, D51): limites de preço, prazo de liberação do saldo, repasse mínimo, carência, renovação Pix e reembolso. Valores em centavos, dias ou horas.",
  },
];

/** Categorias de lançamento (D05), na ordem de exibição. */
export const BASE_CATEGORIES = [
  { slug: "arte-e-ilustracao", name: "Arte e ilustração" },
  { slug: "musica", name: "Música" },
  { slug: "educacao-e-cursos", name: "Educação e cursos" },
  { slug: "fitness-e-bem-estar", name: "Fitness e bem-estar" },
  { slug: "culinaria", name: "Culinária" },
  { slug: "games", name: "Games" },
  { slug: "tecnologia", name: "Tecnologia" },
  { slug: "fotografia", name: "Fotografia" },
  { slug: "humor", name: "Humor" },
  { slug: "podcasts", name: "Podcasts" },
  { slug: "escrita", name: "Escrita" },
  { slug: "moda-e-beleza", name: "Moda e beleza" },
] as const;

/** Cria flags e configurações que faltam. Devolve quantos registros foram criados. */
/**
 * Comissão inicial (D30, PROVISÓRIA): 15% sobre o bruto. Só entra se ainda não houver regra
 * global; depois disso, mudanças são feitas pela administração e ficam no histórico.
 */
export const BASE_GLOBAL_COMMISSION = {
  basisPoints: 1500,
  reason: "Comissão inicial (D30, provisória).",
};

export async function seedBase(prisma: PrismaClient): Promise<number> {
  let created = 0;
  for (const flag of BASE_FEATURE_FLAGS) {
    const result = await prisma.featureFlag.createMany({ data: [flag], skipDuplicates: true });
    created += result.count;
  }
  for (const setting of BASE_SETTINGS) {
    const result = await prisma.platformSetting.createMany({
      data: [setting],
      skipDuplicates: true,
    });
    created += result.count;
  }
  const categories = await prisma.category.createMany({
    data: BASE_CATEGORIES.map((category, index) => ({ ...category, sortOrder: (index + 1) * 10 })),
    skipDuplicates: true,
  });
  created += categories.count;
  const hasGlobal = await prisma.commissionRule.findFirst({ where: { scope: "GLOBAL" } });
  if (!hasGlobal) {
    await prisma.commissionRule.create({
      data: {
        scope: "GLOBAL",
        basisPoints: BASE_GLOBAL_COMMISSION.basisPoints,
        reason: BASE_GLOBAL_COMMISSION.reason,
        effectiveFrom: new Date("2026-01-01T00:00:00Z"),
      },
    });
    created += 1;
  }
  return created;
}
