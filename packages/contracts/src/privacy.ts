import { z } from "zod";

/** Parâmetros de privacidade (PlatformSetting `privacy.parameters`, §14). */
export const privacyParametersSchema = z.object({
  /** Intervalo mínimo entre dois pedidos de cópia dos dados. */
  exportCooldownHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30),
  /** Dias que os arquivos ficam disponíveis antes de serem apagados. */
  exportRetentionDays: z.number().int().min(1).max(30),
});
export type PrivacyParameters = z.infer<typeof privacyParametersSchema>;

export const dataExportStatusSchema = z.enum(["PENDING", "READY", "FAILED", "EXPIRED"]);
export type DataExportStatus = z.infer<typeof dataExportStatusSchema>;

/** Pedido de cópia dos dados, como o titular vê no painel. */
export const dataExportSchema = z.object({
  id: z.uuid(),
  status: dataExportStatusSchema,
  createdAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime().nullable(),
});
export type DataExport = z.infer<typeof dataExportSchema>;

export const dataExportListSchema = z.object({
  exports: z.array(dataExportSchema),
  /** Quando o próximo pedido pode ser feito; null se já pode. */
  nextRequestAt: z.iso.datetime().nullable(),
});
export type DataExportList = z.infer<typeof dataExportListSchema>;

export const dataExportFileSchema = z.enum(["json", "text"]);
export type DataExportFile = z.infer<typeof dataExportFileSchema>;

/** Endereço assinado e curto; relativo no armazenamento local de desenvolvimento. */
export const dataExportDownloadSchema = z.object({ url: z.string().min(1) });
