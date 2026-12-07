import { z } from "zod";
import { adminNoteSchema } from "#src/admin-finance";

/** Moderação das denúncias (§15.2, ADR 0030). */
export const MODERATION_MESSAGES = {
  alreadyDecided: "Esta denúncia já foi decidida.",
  noPost: "Esta denúncia é de perfil: não há post para retirar.",
  postGone: "O post já não está publicado.",
} as const;

export const moderationActionSchema = z.enum(["DISMISS", "REMOVE_POST", "WARN"]);
export type ModerationAction = z.infer<typeof moderationActionSchema>;

/** Limites configuráveis (PlatformSetting `moderation.parameters`). */
export const moderationParametersSchema = z.object({
  warningsAlertThreshold: z.number().int().min(1).max(20),
});
export type ModerationParameters = z.infer<typeof moderationParametersSchema>;

export const reportDecisionInputSchema = z.object({
  action: moderationActionSchema,
  /** Retirar o post também pode advertir o criador. */
  warn: z.boolean().default(false),
  /** Motivo: vai para o criador afetado (retirada ou advertência) e para a auditoria. */
  note: adminNoteSchema,
});
export type ReportDecisionInput = z.infer<typeof reportDecisionInputSchema>;

export const reportDecisionResponseSchema = z.object({
  id: z.uuid(),
  status: z.enum(["RESOLVED", "DISMISSED"]),
  resolution: moderationActionSchema,
  /** Outras denúncias abertas do mesmo post resolvidas junto. */
  alsoResolved: z.number().int(),
  creatorWarnings: z.number().int(),
  /** Chegou ao limite de advertências: o painel recomenda avaliar suspensão. */
  warningLimitReached: z.boolean(),
});
export type ReportDecisionResponse = z.infer<typeof reportDecisionResponseSchema>;
