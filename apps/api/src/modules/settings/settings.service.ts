import { financeParametersSchema, type FinanceParameters } from "@pc/contracts";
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
