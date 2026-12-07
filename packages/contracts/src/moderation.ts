import { z } from "zod";
import { adminNoteSchema } from "#src/admin-finance";

/** Moderação das denúncias (§15.2, ADR 0030). */
export const MODERATION_MESSAGES = {
  alreadyDecided: "Esta denúncia já foi decidida.",
  noPost: "Esta denúncia é de perfil: não há post para retirar.",
  postGone: "O post já não está publicado.",
  appealClosed: "O prazo para contestar esta retirada acabou.",
  appealExists: "Esta retirada já foi contestada.",
  appealNotRemoved: "Só posts retirados pela moderação podem ser contestados.",
  appealSameModerator:
    "Quem retirou o post não revisa a contestação. Outra pessoa da moderação precisa decidir.",
  appealDecided: "Esta contestação já foi decidida.",
  appealReasonTooShort: "Explique em pelo menos 10 caracteres por que o post deve voltar.",
} as const;

export const moderationActionSchema = z.enum(["DISMISS", "REMOVE_POST", "WARN"]);
export type ModerationAction = z.infer<typeof moderationActionSchema>;

/** Limites configuráveis (PlatformSetting `moderation.parameters`). */
export const moderationParametersSchema = z.object({
  warningsAlertThreshold: z.number().int().min(1).max(20),
  /** Dias que o criador tem para contestar uma retirada (§15.2). */
  appealWindowDays: z.number().int().min(1).max(90).default(14),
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

// --- Contestação de retirada (§15.2) ----------------------------------------------------------

export const appealStatusSchema = z.enum(["PENDING", "UPHELD", "REVERSED"]);
export type AppealStatus = z.infer<typeof appealStatusSchema>;

export const appealInputSchema = z.object({
  reason: z.string().trim().min(10, MODERATION_MESSAGES.appealReasonTooShort).max(2000),
});
export type AppealInput = z.infer<typeof appealInputSchema>;

const appealSummarySchema = z.object({
  id: z.uuid(),
  status: appealStatusSchema,
  reason: z.string(),
  decisionNote: z.string().nullable(),
  createdAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
});

/** Post retirado do criador, com o motivo e a contestação (se houver). */
export const removedPostSchema = z.object({
  reportId: z.uuid(),
  postId: z.uuid(),
  title: z.string().nullable(),
  removedAt: z.iso.datetime(),
  removalNote: z.string().nullable(),
  appealDeadline: z.iso.datetime(),
  canAppeal: z.boolean(),
  appeal: appealSummarySchema.nullable(),
});
export type RemovedPost = z.infer<typeof removedPostSchema>;
export const removedPostsResponseSchema = z.object({ posts: z.array(removedPostSchema) });
export type RemovedPostsResponse = z.infer<typeof removedPostsResponseSchema>;

export const adminAppealSchema = appealSummarySchema.extend({
  report: z.object({
    protocol: z.string(),
    category: z.string(),
    resolutionNote: z.string().nullable(),
    resolvedAt: z.iso.datetime().nullable(),
    resolvedBy: z.string().nullable(),
  }),
  post: z.object({ id: z.uuid(), title: z.string().nullable() }),
  creator: z.object({ handle: z.string(), publicName: z.string() }),
  /** Falso para quem retirou o post: a revisão é de outra pessoa. */
  canDecide: z.boolean(),
});
export type AdminAppeal = z.infer<typeof adminAppealSchema>;
export const adminAppealsResponseSchema = z.object({ appeals: z.array(adminAppealSchema) });
export type AdminAppealsResponse = z.infer<typeof adminAppealsResponseSchema>;
export const adminAppealsQuerySchema = z.object({
  status: appealStatusSchema.default("PENDING"),
});

export const appealDecisionInputSchema = z.object({
  decision: z.enum(["UPHOLD", "REVERSE"]),
  /** Vai para o criador e para a auditoria. */
  note: adminNoteSchema,
});
export type AppealDecisionInput = z.infer<typeof appealDecisionInputSchema>;
