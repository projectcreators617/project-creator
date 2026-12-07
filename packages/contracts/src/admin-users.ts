import { z } from "zod";
import { adminNoteSchema } from "#src/admin-finance";
import { adminRoleSchema, roleSchema } from "#src/auth";
import { creatorStatusSchema } from "#src/creators";

/** Usuários e criadores no painel (§4.4, ADR 0029). */
export const ADMIN_USERS_MESSAGES = {
  self: "Você não pode alterar a própria conta por aqui.",
  superAdmin: "Contas de super administrador não são suspensas por aqui.",
  unchanged: "A conta já está nessa situação.",
} as const;

export const userStatusSchema = z.enum(["ACTIVE", "SUSPENDED", "BANNED"]);
export type UserStatus = z.infer<typeof userStatusSchema>;

export const adminUsersQuerySchema = z.object({
  /** Nome, e-mail ou @ do criador (parte do texto). */
  q: z.string().trim().max(120).optional(),
  status: userStatusSchema.optional(),
  creatorsOnly: z.enum(["true", "false"]).optional(),
  cursor: z.uuid().optional(),
});
export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;

export const adminUserSummarySchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  email: z.string(),
  role: roleSchema,
  adminRoles: z.array(adminRoleSchema),
  status: userStatusSchema,
  createdAt: z.iso.datetime(),
  creator: z.object({ handle: z.string(), status: creatorStatusSchema }).nullable(),
});
export type AdminUserSummary = z.infer<typeof adminUserSummarySchema>;

export const adminUsersResponseSchema = z.object({
  items: z.array(adminUserSummarySchema),
  nextCursor: z.uuid().nullable(),
});
export type AdminUsersResponse = z.infer<typeof adminUsersResponseSchema>;

export const adminUserHistoryEntrySchema = z.object({
  at: z.iso.datetime(),
  actorName: z.string().nullable(),
  from: userStatusSchema,
  to: userStatusSchema,
  reason: z.string(),
});

export const adminUserDetailSchema = adminUserSummarySchema.extend({
  emailVerified: z.boolean(),
  twoFactorEnabled: z.boolean(),
  openSubscriptions: z.number().int(),
  creator: z
    .object({
      handle: z.string(),
      publicName: z.string(),
      status: creatorStatusSchema,
      kycApproved: z.boolean(),
      activeSubscribers: z.number().int(),
    })
    .nullable(),
  history: z.array(adminUserHistoryEntrySchema),
});
export type AdminUserDetail = z.infer<typeof adminUserDetailSchema>;

export const adminUserStatusInputSchema = z.object({
  status: userStatusSchema,
  reason: adminNoteSchema,
});
export type AdminUserStatusInput = z.infer<typeof adminUserStatusInputSchema>;
