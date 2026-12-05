/**
 * seed:base — dados mínimos de configuração, válidos em QUALQUER ambiente (PRODUCT_SPEC §16.2).
 * Idempotente: cria o que falta e NUNCA sobrescreve valores já existentes (podem ter sido
 * alterados pelo admin). Categorias (Fase 2) e comissão (Fase 3) entram nas suas fases.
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
    key: "pix_automatic",
    enabled: false,
    description: "Pix Automático para renovações, quando o provedor suportar (D12).",
  },
] as const;

export const BASE_SETTINGS: { key: string; value: Prisma.InputJsonValue; description: string }[] = [
  {
    key: "legal.document_versions",
    value: { termsOfUse: "0-rascunho", privacyPolicy: "0-rascunho" },
    description:
      "Versões vigentes dos documentos legais aceitos no cadastro (ConsentRecord). Rascunhos até o jurídico entregar (D70).",
  },
];

/** Cria flags e configurações que faltam. Devolve quantos registros foram criados. */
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
  return created;
}
