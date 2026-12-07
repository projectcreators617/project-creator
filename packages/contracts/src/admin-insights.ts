import { z } from "zod";

/** Painel de métricas e auditoria da administração (§12, §4.4, ADR 0032). */
export const adminMetricsQuerySchema = z.object({
  days: z.coerce
    .number()
    .pipe(z.union([z.literal(7), z.literal(30), z.literal(90)]))
    .default(30),
  /** @ de um criador: as mesmas métricas só dele. */
  creator: z.string().trim().max(40).optional(),
  /** §12: métricas excluem dados de teste; no ambiente de teste dá para incluí-los. */
  includeTest: z.enum(["true", "false"]).default("false"),
});
export type AdminMetricsQuery = z.infer<typeof adminMetricsQuerySchema>;

export const adminMetricsSchema = z.object({
  days: z.number().int(),
  creator: z.object({ handle: z.string(), publicName: z.string() }).nullable(),
  includesTest: z.boolean(),
  activeSubscribers: z.number().int(),
  newSubscriptions: z.number().int(),
  cancellations: z.number().int(),
  /** Churn do mês corrente, em pontos-base (100 = 1%). Null sem base no início do mês. */
  monthlyChurnBasisPoints: z.number().int().nullable(),
  mrrCents: z.number().int(),
  gmvCents: z.number().int(),
  creatorNetCents: z.number().int(),
  platformRevenueCents: z.number().int(),
  /** Receita bruta do período ÷ assinantes que pagaram no período. */
  arpuCents: z.number().int().nullable(),
  /** Só na visão global. */
  activeCreators: z.number().int().nullable(),
  newUsers: z.number().int().nullable(),
});
export type AdminMetrics = z.infer<typeof adminMetricsSchema>;

export const auditQuerySchema = z.object({
  /** Começo da ação (ex.: "admin.", "auth.login"). */
  action: z.string().trim().max(80).optional(),
  actorEmail: z.string().trim().max(254).optional(),
  resourceId: z.string().trim().max(80).optional(),
  cursor: z.uuid().optional(),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export const auditEntrySchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  action: z.string(),
  actorType: z.enum(["USER", "ADMIN", "SYSTEM"]),
  actor: z.object({ displayName: z.string(), email: z.string() }).nullable(),
  resourceType: z.string().nullable(),
  resourceId: z.string().nullable(),
  before: z.unknown(),
  after: z.unknown(),
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

export const auditResponseSchema = z.object({
  items: z.array(auditEntrySchema),
  nextCursor: z.uuid().nullable(),
});
export type AuditResponse = z.infer<typeof auditResponseSchema>;
