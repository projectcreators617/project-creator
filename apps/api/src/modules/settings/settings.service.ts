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
