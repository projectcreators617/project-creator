import { z } from "zod";
import { adminNoteSchema } from "#src/admin-finance";
import { adminRoleSchema, emailSchema, roleSchema } from "#src/auth";

/** Equipe administrativa (§4.4, ADR 0028): só SUPER_ADMIN consulta e altera. */
export const STAFF_MESSAGES = {
  notFound: "Nenhuma conta ativa com esse e-mail.",
  self: "Você não pode alterar os próprios papéis.",
  superAdmin: "Papéis de super administrador não são alterados por aqui.",
  creator: "Contas de criador não podem fazer parte da equipe administrativa.",
  unchanged: "Os papéis informados são os mesmos de agora.",
} as const;

export const staffMemberSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  email: z.string(),
  role: roleSchema,
  adminRoles: z.array(adminRoleSchema),
  twoFactorEnabled: z.boolean(),
});
export type StaffMember = z.infer<typeof staffMemberSchema>;

export const staffListResponseSchema = z.object({ items: z.array(staffMemberSchema) });
export type StaffListResponse = z.infer<typeof staffListResponseSchema>;

/** Papéis vazios tiram a conta da equipe (volta a ser conta comum). */
export const staffUpdateInputSchema = z.object({
  email: emailSchema,
  adminRoles: z.array(adminRoleSchema).max(3),
  reason: adminNoteSchema,
});
export type StaffUpdateInput = z.infer<typeof staffUpdateInputSchema>;
