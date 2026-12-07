import { z } from "zod";

/**
 * Autorização de quem aparece no conteúdo (PRODUCT_SPEC §15.1). O criador registra cada pessoa
 * identificável, declarando que ela é maior de 18 anos e autorizou o uso da imagem; o post que
 * mostra outras pessoas só é publicado ligado a autorizações ativas. Revogar tira do ar os posts
 * ligados. A conferência por documento depende do provedor (D66).
 */
export const PARTICIPANT_MESSAGES = {
  nameRequired: "Informe o nome da pessoa.",
  nameTooLong: "O nome pode ter no máximo 120 caracteres.",
  adultRequired: "Confirme que a pessoa tem 18 anos ou mais.",
  authorizationRequired: "Confirme que a pessoa autorizou o uso da imagem.",
  participantsRequired: "Escolha quem aparece no post ou marque que não aparece mais ninguém.",
  participantsInvalid: "Uma das autorizações escolhidas não é sua ou foi revogada.",
  participantsNotAllowed: "Tire as pessoas escolhidas ou marque que o post mostra outras pessoas.",
  alreadyRevoked: "Esta autorização já foi revogada.",
} as const;

export const postPeopleSchema = z.enum(["NO_OTHERS", "WITH_PARTICIPANTS"]);
export type PostPeople = z.infer<typeof postPeopleSchema>;

export const createParticipantRequestSchema = z.object({
  participantName: z
    .string()
    .trim()
    .min(1, PARTICIPANT_MESSAGES.nameRequired)
    .max(120, PARTICIPANT_MESSAGES.nameTooLong),
  adultDeclared: z.literal(true, PARTICIPANT_MESSAGES.adultRequired),
  authorizationDeclared: z.literal(true, PARTICIPANT_MESSAGES.authorizationRequired),
});
export type CreateParticipantRequest = z.infer<typeof createParticipantRequestSchema>;

export const participantSchema = z.object({
  id: z.uuid(),
  participantName: z.string(),
  adultDeclaredAt: z.iso.datetime(),
  revokedAt: z.iso.datetime().nullable(),
  /** Posts ligados que não foram apagados. */
  postCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});
export type Participant = z.infer<typeof participantSchema>;

export const participantsResponseSchema = z.object({ participants: z.array(participantSchema) });

export const revokeParticipantResponseSchema = z.object({
  participant: participantSchema,
  /** Posts publicados ou agendados que saíram do ar (viraram arquivados). */
  archivedPosts: z.number().int().nonnegative(),
});
export type ParticipantsResponse = z.infer<typeof participantsResponseSchema>;
export type RevokeParticipantResponse = z.infer<typeof revokeParticipantResponseSchema>;
