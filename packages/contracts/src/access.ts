import { z } from "zod";
import { emailSchema } from "#src/auth";

/**
 * Acesso no lançamento controlado (PRODUCT_SPEC §21, Fase 6). Com a flag `signup_invite_only`
 * ligada, só e-mails da lista de convidados criam conta; quem já tem conta entra normalmente.
 * Criadores continuam entrando por convite ou candidatura (D07).
 */
export const ACCESS_MESSAGES = {
  signupInviteRequired:
    "No momento, o cadastro está aberto só para convidados. Se você recebeu um convite, use o mesmo e-mail.",
  emailsRequired: "Informe ao menos um e-mail.",
  tooManyEmails: "Envie no máximo 200 e-mails por vez.",
  reasonRequired: "Explique o motivo em pelo menos 10 caracteres.",
  alreadyRevoked: "Este convite já foi retirado.",
} as const;

export const signupInviteSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  note: z.string().nullable(),
  invitedBy: z.string().nullable(),
  /** A pessoa já criou a conta com este e-mail. */
  accountCreated: z.boolean(),
  revokedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type SignupInvite = z.infer<typeof signupInviteSchema>;

export const adminAccessResponseSchema = z.object({
  inviteOnly: z.boolean(),
  invites: z.array(signupInviteSchema),
});
export type AdminAccessResponse = z.infer<typeof adminAccessResponseSchema>;

const reasonSchema = z.string().trim().min(10, ACCESS_MESSAGES.reasonRequired).max(500);

export const setInviteOnlyRequestSchema = z.object({
  enabled: z.boolean(),
  reason: reasonSchema,
});
export type SetInviteOnlyRequest = z.infer<typeof setInviteOnlyRequestSchema>;

export const addSignupInvitesRequestSchema = z.object({
  emails: z
    .array(emailSchema)
    .min(1, ACCESS_MESSAGES.emailsRequired)
    .max(200, ACCESS_MESSAGES.tooManyEmails),
  note: z
    .string()
    .trim()
    .max(200)
    .transform((value) => value || null)
    .nullable()
    .default(null),
});
export type AddSignupInvitesRequest = z.input<typeof addSignupInvitesRequestSchema>;

export const addSignupInvitesResponseSchema = z.object({
  /** Novos ou reativados. */
  added: z.number().int().nonnegative(),
  /** Já estavam na lista, ativos. */
  unchanged: z.number().int().nonnegative(),
});
export type AddSignupInvitesResponse = z.infer<typeof addSignupInvitesResponseSchema>;
