/**
 * Favoritos, central de notificações e denúncias (Fase 2: §4.3, §11 e §15.3).
 */
import { z } from "zod";
import { creatorCardSchema } from "#src/discovery";
import { postPeopleSchema } from "#src/participants";

// --- Favoritos -------------------------------------------------------------------

export const FAVORITES_PAGE_SIZE = 24;

export const favoriteStatusSchema = z.object({ favorited: z.boolean() });
export type FavoriteStatus = z.infer<typeof favoriteStatusSchema>;

export const favoritesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const favoritesResponseSchema = z.object({
  creators: z.array(creatorCardSchema),
  page: z.number().int(),
  hasMore: z.boolean(),
});
export type FavoritesResponse = z.infer<typeof favoritesResponseSchema>;

// --- Notificações ----------------------------------------------------------------

export const NOTIFICATIONS_PAGE_SIZE = 20;

export const notificationTypeSchema = z.enum([
  "KYC_APPROVED",
  "KYC_REJECTED",
  "CREATOR_APPLICATION_APPROVED",
  "CREATOR_APPLICATION_REJECTED",
  "REPORT_RECEIVED",
  "SUBSCRIPTION_ACTIVATED",
  "SUBSCRIPTION_PAYMENT_NOT_CONFIRMED",
  "SUBSCRIPTION_RENEWAL_CHARGE",
  "SUBSCRIPTION_PAST_DUE",
  "SUBSCRIPTION_CANCELED",
  "SUBSCRIPTION_EXPIRED",
  "CREATOR_NEW_SUBSCRIBER",
  "CREATOR_SUBSCRIPTION_CANCELED",
  "CREATOR_SUBSCRIPTION_ENDED",
  "SUBSCRIPTION_REFUNDED",
  "SUBSCRIPTION_CHARGEBACK",
  "PAYMENT_REFUNDED",
  "CREATOR_SUBSCRIPTION_REFUNDED",
  "CREATOR_CHARGEBACK",
  "CREATOR_BALANCE_RELEASED",
  "PAYOUT_PAID",
  "PAYOUT_FAILED",
  "PAYOUT_REJECTED",
  "PAYOUT_ACCOUNT_CHANGED",
  "MODERATION_POST_REMOVED",
  "MODERATION_WARNING",
  "REPORT_DECIDED",
  "MODERATION_APPEAL_DECIDED",
]);
export type NotificationType = z.infer<typeof notificationTypeSchema>;

export const notificationSchema = z.object({
  id: z.uuid(),
  type: notificationTypeSchema,
  title: z.string(),
  body: z.string(),
  /** Caminho interno do site, ou null. */
  link: z.string().nullable(),
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type Notification = z.infer<typeof notificationSchema>;

export const notificationsQuerySchema = z.object({
  /** Id do último aviso recebido: os ids são ordenados pelo tempo (UUID v7). */
  before: z.uuid().optional(),
});

export const notificationsResponseSchema = z.object({
  notifications: z.array(notificationSchema),
  unreadCount: z.number().int(),
  nextBefore: z.uuid().nullable(),
});
export type NotificationsResponse = z.infer<typeof notificationsResponseSchema>;

export const unreadCountResponseSchema = z.object({ unreadCount: z.number().int() });
export type UnreadCountResponse = z.infer<typeof unreadCountResponseSchema>;

// --- Denúncias -------------------------------------------------------------------

export const reportCategorySchema = z.enum([
  "MINOR_SAFETY",
  "VIOLENCE_THREAT",
  "HATE_HARASSMENT",
  "FRAUD_SCAM",
  "COPYRIGHT",
  "PRIVACY",
  "ADULT_CONTENT",
  "SPAM",
  "OTHER",
]);
export type ReportCategory = z.infer<typeof reportCategorySchema>;

/**
 * Prioridade da fila (§15.2): menores > violência e ameaça > fraude e golpe > direitos
 * autorais > demais. 1 é a mais urgente.
 */
export const REPORT_PRIORITY: Record<ReportCategory, number> = {
  MINOR_SAFETY: 1,
  VIOLENCE_THREAT: 2,
  HATE_HARASSMENT: 2,
  FRAUD_SCAM: 3,
  COPYRIGHT: 4,
  PRIVACY: 5,
  ADULT_CONTENT: 5,
  SPAM: 5,
  OTHER: 5,
};

export const reportStatusSchema = z.enum(["OPEN", "IN_REVIEW", "RESOLVED", "DISMISSED"]);
export type ReportStatus = z.infer<typeof reportStatusSchema>;

export const REPORT_DESCRIPTION_MIN = 10;
export const REPORT_DESCRIPTION_MAX = 2000;

export const createReportRequestSchema = z.object({
  target: z.discriminatedUnion("type", [
    z.object({ type: z.literal("PROFILE"), handle: z.string().min(1).max(30) }),
    z.object({ type: z.literal("POST"), postId: z.uuid() }),
  ]),
  category: reportCategorySchema,
  description: z
    .string()
    .trim()
    .min(
      REPORT_DESCRIPTION_MIN,
      `Descreva o problema em pelo menos ${REPORT_DESCRIPTION_MIN} caracteres.`,
    )
    .max(REPORT_DESCRIPTION_MAX, `A descrição pode ter até ${REPORT_DESCRIPTION_MAX} caracteres.`),
});
export type CreateReportRequest = z.infer<typeof createReportRequestSchema>;

export const createReportResponseSchema = z.object({
  protocol: z.string(),
  createdAt: z.iso.datetime(),
});
export type CreateReportResponse = z.infer<typeof createReportResponseSchema>;

const reportTargetSummarySchema = z.object({
  targetType: z.enum(["PROFILE", "POST"]),
  creator: z.object({ handle: z.string(), publicName: z.string() }),
  post: z.object({ id: z.uuid(), title: z.string().nullable() }).nullable(),
});

export const myReportSchema = reportTargetSummarySchema.extend({
  protocol: z.string(),
  category: reportCategorySchema,
  status: reportStatusSchema,
  createdAt: z.iso.datetime(),
});
export type MyReport = z.infer<typeof myReportSchema>;

export const myReportsResponseSchema = z.object({ reports: z.array(myReportSchema) });
export type MyReportsResponse = z.infer<typeof myReportsResponseSchema>;

export const adminReportsQuerySchema = z.object({
  status: reportStatusSchema.default("OPEN"),
});

export const adminReportSchema = reportTargetSummarySchema.extend({
  id: z.uuid(),
  protocol: z.string(),
  category: reportCategorySchema,
  priority: z.number().int(),
  status: reportStatusSchema,
  description: z.string(),
  /** Quem denunciou: só o tipo (a identidade fica na auditoria para a Fase 4). */
  reporterKind: z.enum(["USER", "VISITOR"]),
  createdAt: z.iso.datetime(),
  /** Advertências que o criador já tem (§15.2). */
  creatorWarnings: z.number().int(),
  /** Quem o criador declarou que aparece no post (§15.1). Só para a moderação. */
  postPeople: z
    .object({
      people: postPeopleSchema,
      participants: z.array(z.object({ name: z.string(), revoked: z.boolean() })),
    })
    .nullable(),
  decision: z
    .object({
      action: z.enum(["DISMISS", "REMOVE_POST", "WARN"]),
      note: z.string(),
      decidedBy: z.string().nullable(),
      decidedAt: z.iso.datetime(),
    })
    .nullable(),
});
export type AdminReport = z.infer<typeof adminReportSchema>;

export const adminReportsResponseSchema = z.object({ reports: z.array(adminReportSchema) });
export type AdminReportsResponse = z.infer<typeof adminReportsResponseSchema>;
