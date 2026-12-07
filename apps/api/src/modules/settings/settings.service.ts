import {
  alertParametersSchema,
  financeParametersSchema,
  moderationParametersSchema,
  privacyParametersSchema,
  riskParametersSchema,
  type AlertParameters,
  type FinanceParameters,
  type ModerationParameters,
  type PrivacyParameters,
  type RiskParameters,
} from "@pc/contracts";
import { z } from "zod";
import type { Db } from "../../shared/db.js";

const legalVersionsSchema = z.object({
  termsOfUse: z.string().min(1),
  privacyPolicy: z.string().min(1),
  contentPolicy: z.string().min(1),
});
export type LegalVersions = z.infer<typeof legalVersionsSchema>;

/** Versões vigentes dos documentos legais (PlatformSetting, criado pelo seed:base). */
export async function getLegalVersions(db: Db): Promise<LegalVersions> {
  const setting = await db.platformSetting.findUnique({
    where: { key: "legal.document_versions" },
  });
  if (!setting) {
    throw new Error("Configuração legal.document_versions ausente: rode `pnpm db:seed`.");
  }
  return legalVersionsSchema.parse(setting.value);
}

/** Parâmetros financeiros vigentes (PlatformSetting `finance.parameters`, criado pelo seed:base). */
export async function getFinanceParameters(db: Db): Promise<FinanceParameters> {
  const setting = await db.platformSetting.findUnique({ where: { key: "finance.parameters" } });
  if (!setting) {
    throw new Error("Configuração finance.parameters ausente: rode `pnpm db:seed`.");
  }
  return financeParametersSchema.parse(setting.value);
}

/** Limites do antifraude (PlatformSetting `risk.parameters`, criado pelo seed:base). */
export async function getRiskParameters(db: Db): Promise<RiskParameters> {
  const setting = await db.platformSetting.findUnique({ where: { key: "risk.parameters" } });
  if (!setting) throw new Error("Configuração risk.parameters ausente: rode `pnpm db:seed`.");
  return riskParametersSchema.parse(setting.value);
}

const planLimitsSettingSchema = z.object({ maxActivePlans: z.number().int().min(1).max(50) });
export type PlanLimitsSetting = z.infer<typeof planLimitsSettingSchema>;

/** Limite de planos ativos por criador (PlatformSetting `plan.limits`, D11). */
export async function getPlanLimitsSetting(db: Db): Promise<PlanLimitsSetting> {
  const setting = await db.platformSetting.findUnique({ where: { key: "plan.limits" } });
  if (!setting) throw new Error("Configuração plan.limits ausente: rode `pnpm db:seed`.");
  return planLimitsSettingSchema.parse(setting.value);
}

const sandboxPaymentsSettingSchema = z.object({
  pixFeeBasisPoints: z.number().int().min(0).max(10_000),
  pixFeeFixedCents: z.number().int().min(0),
  cardFeeBasisPoints: z.number().int().min(0).max(10_000),
  cardFeeFixedCents: z.number().int().min(0),
});
export type SandboxPaymentsSetting = z.infer<typeof sandboxPaymentsSettingSchema>;

/** Taxas fictícias do simulador de pagamentos (PlatformSetting `payments.sandbox`). */
export async function getSandboxPaymentsSetting(db: Db): Promise<SandboxPaymentsSetting> {
  const setting = await db.platformSetting.findUnique({ where: { key: "payments.sandbox" } });
  if (!setting) throw new Error("Configuração payments.sandbox ausente: rode `pnpm db:seed`.");
  return sandboxPaymentsSettingSchema.parse(setting.value);
}

/** Limites da moderação (PlatformSetting `moderation.parameters`, §15.2). */
export async function getModerationParameters(db: Db): Promise<ModerationParameters> {
  const setting = await db.platformSetting.findUnique({ where: { key: "moderation.parameters" } });
  if (!setting) throw new Error("Configuração moderation.parameters ausente: rode `pnpm db:seed`.");
  return moderationParametersSchema.parse(setting.value);
}

/** Prazos da cópia dos dados (PlatformSetting `privacy.parameters`, §14). */
export async function getPrivacyParameters(db: Db): Promise<PrivacyParameters> {
  const setting = await db.platformSetting.findUnique({ where: { key: "privacy.parameters" } });
  if (!setting) throw new Error("Configuração privacy.parameters ausente: rode `pnpm db:seed`.");
  return privacyParametersSchema.parse(setting.value);
}

/** Limites dos alertas operacionais (PlatformSetting `alerts.parameters`, §18). */
export async function getAlertParameters(db: Db): Promise<AlertParameters> {
  const setting = await db.platformSetting.findUnique({ where: { key: "alerts.parameters" } });
  if (!setting) throw new Error("Configuração alerts.parameters ausente: rode `pnpm db:seed`.");
  return alertParametersSchema.parse(setting.value);
}
