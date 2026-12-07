import { z } from "zod";
import { subscriptionStatusSchema } from "#src/subscriptions";

/** Assinaturas e jobs com falha no painel (§4.4, ADR 0031). */

export const adminSubscriptionsQuerySchema = z.object({
  /** E-mail ou nome do assinante, ou @ do criador. */
  q: z.string().trim().max(120).optional(),
  status: subscriptionStatusSchema.optional(),
  cursor: z.uuid().optional(),
});
export type AdminSubscriptionsQuery = z.infer<typeof adminSubscriptionsQuerySchema>;

export const adminSubscriptionSchema = z.object({
  id: z.uuid(),
  status: subscriptionStatusSchema,
  subscriber: z.object({ displayName: z.string(), email: z.string() }),
  creator: z.object({ handle: z.string(), publicName: z.string() }),
  planName: z.string(),
  amountCents: z.number().int(),
  currentPeriodEnd: z.iso.datetime().nullable(),
  isTest: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type AdminSubscription = z.infer<typeof adminSubscriptionSchema>;

export const adminSubscriptionsResponseSchema = z.object({
  items: z.array(adminSubscriptionSchema),
  nextCursor: z.uuid().nullable(),
});
export type AdminSubscriptionsResponse = z.infer<typeof adminSubscriptionsResponseSchema>;

export const adminSubscriptionDetailSchema = adminSubscriptionSchema.extend({
  events: z.array(
    z.object({
      from: subscriptionStatusSchema.nullable(),
      to: subscriptionStatusSchema,
      reason: z.string(),
      source: z.enum(["PAYMENT", "USER", "SYSTEM", "ADMIN"]),
      occurredAt: z.iso.datetime(),
    }),
  ),
  payments: z.array(
    z.object({
      id: z.uuid(),
      status: z.string(),
      method: z.string(),
      amountCents: z.number().int(),
      createdAt: z.iso.datetime(),
    }),
  ),
});
export type AdminSubscriptionDetail = z.infer<typeof adminSubscriptionDetailSchema>;

export const failedJobSchema = z.object({
  id: z.uuid(),
  queue: z.string(),
  /** Tentativas feitas (a primeira conta). */
  attempts: z.number().int(),
  createdAt: z.iso.datetime(),
  failedAt: z.iso.datetime().nullable(),
  /** Só a mensagem do erro, sem pilha nem dados do job. */
  error: z.string().nullable(),
});
export type FailedJob = z.infer<typeof failedJobSchema>;

export const failedJobsResponseSchema = z.object({ items: z.array(failedJobSchema) });
export type FailedJobsResponse = z.infer<typeof failedJobsResponseSchema>;

export const retryJobInputSchema = z.object({ queue: z.string().min(1).max(80) });
export const retryJobResponseSchema = z.object({ retried: z.boolean() });

/**
 * Limites dos alertas operacionais (PlatformSetting `alerts.parameters`, §18). Cada alerta
 * olha uma janela recente e dispara uma vez por janela (sem repetir o mesmo aviso).
 */
export const alertParametersSchema = z.object({
  windowMinutes: z.number().int().min(10).max(1440).default(60),
  webhookRejected: z.number().int().min(1).default(5),
  webhookStuckMinutes: z.number().int().min(5).max(1440).default(15),
  failedJobs: z.number().int().min(1).default(5),
  reconciliationIssues: z.number().int().min(1).default(1),
  payoutFailures: z.number().int().min(1).default(1),
  chargebacks: z.number().int().min(1).default(3),
  criticalReports: z.number().int().min(1).default(3),
});
export type AlertParameters = z.infer<typeof alertParametersSchema>;
