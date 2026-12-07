/**
 * Contratos de posts (PRODUCT_SPEC §7.1, §7.3). O texto é escrito com marcação simples e
 * convertido em HTML sanitizado no servidor; o navegador nunca envia HTML.
 */
import { z } from "zod";
import { postPeopleSchema } from "#src/participants";
import { mediaStatusSchema } from "#src/media";

export const POST_MESSAGES = {
  titleTooLong: "O título pode ter no máximo 120 caracteres.",
  bodyTooLong: "O texto pode ter no máximo 20.000 caracteres.",
  previewTitleTooLong: "O título da prévia pode ter no máximo 120 caracteres.",
  previewTextTooLong: "O trecho da prévia pode ter no máximo 280 caracteres.",
  empty: "Escreva um texto ou adicione uma imagem ou vídeo antes de publicar.",
  scheduleInPast: "Escolha uma data no futuro para agendar.",
  scheduleTooFar: "Agende para no máximo 1 ano à frente.",
  tooManyImages: (max: number) => `Adicione no máximo ${max} imagens por post.`,
  tooManyVideos: (max: number) => `Adicione no máximo ${max} vídeo por post.`,
  mediaNotReady: "Espere todos os arquivos terminarem de processar.",
  mediaInvalid: "Um dos arquivos não pode ser usado neste post.",
  posterInvalid: "A capa precisa ser uma imagem sua, ligada a um vídeo deste post.",
  kycRequired: "Conclua a verificação de identidade para publicar conteúdo exclusivo.",
  contentPolicyRequired: "Aceite a Política de Conteúdo antes de publicar.",
  removedByModeration: "Este post foi removido pela moderação e não pode ser alterado.",
  plansRequired: "Escolha ao menos um plano que libera este post.",
  plansInvalid: "Um dos planos escolhidos não é seu.",
} as const;

export const POST_BODY_MAX = 20_000;

export const postStatusSchema = z.enum([
  "DRAFT",
  "SCHEDULED",
  "PUBLISHED",
  "ARCHIVED",
  "REMOVED_BY_MODERATION",
]);
export type PostStatus = z.infer<typeof postStatusSchema>;

export const postVisibilitySchema = z.enum(["PUBLIC", "ALL_SUBSCRIBERS", "PLANS"]);
export type PostVisibility = z.infer<typeof postVisibilitySchema>;

export const postRatingSchema = z.enum(["GENERAL", "SENSITIVE"]);
export type PostRating = z.infer<typeof postRatingSchema>;

/** Texto opcional: vazio (ou só espaços) vira null. */
const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .transform((value) => value || null)
    .nullable();

// --- Dados pessoais no texto (§7.1: aviso, sem bloquear) -------------------------------

export type PersonalDataKind = "cpf" | "phone" | "email" | "pixKey";

const PERSONAL_DATA_PATTERNS: Record<PersonalDataKind, RegExp> = {
  cpf: /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/,
  phone: /(?:\+?55\s?)?\(?\b\d{2}\)?\s?9?\d{4}[-\s]?\d{4}\b/,
  email: /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/,
  // Chave Pix aleatória (formato UUID).
  pixKey: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
};

/** Tipos de dado pessoal que o texto parece conter (para avisar quem escreve). */
export function detectPersonalData(text: string): PersonalDataKind[] {
  return (Object.keys(PERSONAL_DATA_PATTERNS) as PersonalDataKind[]).filter((kind) =>
    PERSONAL_DATA_PATTERNS[kind].test(text),
  );
}

export const PERSONAL_DATA_LABELS: Record<PersonalDataKind, string> = {
  cpf: "CPF",
  phone: "telefone",
  email: "e-mail",
  pixKey: "chave Pix",
};

// --- Escrita pelo criador ------------------------------------------------------------

export const postInputSchema = z.object({
  title: optionalText(120, POST_MESSAGES.titleTooLong),
  body: z.string().max(POST_BODY_MAX, POST_MESSAGES.bodyTooLong),
  visibility: postVisibilitySchema,
  rating: postRatingSchema,
  /** Quem aparece (§15.1). Com outras pessoas, ao menos uma autorização ativa em participantIds. */
  people: postPeopleSchema.default("NO_OTHERS"),
  participantIds: z.array(z.uuid()).max(20).default([]),
  previewTitle: optionalText(120, POST_MESSAGES.previewTitleTooLong),
  previewText: optionalText(280, POST_MESSAGES.previewTextTooLong),
  /** Imagem de prévia (purpose POST_PREVIEW, bucket público). */
  previewImageId: z.uuid().nullable(),
  /** Mídia do post (purpose POST), na ordem de exibição. */
  mediaIds: z.array(z.uuid()).max(50),
  /** Planos que liberam o post quando a visibilidade é PLANS (vazio nos outros casos). */
  planIds: z.array(z.uuid()).max(20).default([]),
  /**
   * Capa de cada vídeo (D64): uma imagem do criador, enviada como mídia de post, que não
   * entra na lista de mídia. Vídeo sem capa mostra o primeiro quadro.
   */
  posters: z
    .array(z.object({ mediaId: z.uuid(), posterId: z.uuid() }))
    .max(50)
    .default([]),
});
export type PostInput = z.infer<typeof postInputSchema>;
export type PostInputForm = z.input<typeof postInputSchema>;

export const publishPostRequestSchema = z.object({
  /** Sem data: publica agora. Com data futura: agenda. */
  scheduledAt: z.iso.datetime({ offset: true }).nullable().default(null),
});

export const ownPostsQuerySchema = z.object({ status: postStatusSchema.optional() });

const imageRefSchema = z.object({ id: z.uuid(), url: z.string() });

export const ownPostMediaSchema = z.object({
  id: z.uuid(),
  kind: z.enum(["IMAGE", "VIDEO"]),
  status: mediaStatusSchema,
  /** Miniatura (imagem) ou o próprio arquivo (vídeo), por URL assinada curta. Nulo se não pronta. */
  url: z.string().nullable(),
  /** Capa do vídeo, se houver (miniatura, URL assinada curta). */
  poster: z
    .object({ id: z.uuid(), status: mediaStatusSchema, url: z.string().nullable() })
    .nullable(),
});

/** Post visto pelo próprio criador (painel). */
export const ownPostSchema = z.object({
  id: z.uuid(),
  status: postStatusSchema,
  visibility: postVisibilitySchema,
  rating: postRatingSchema,
  title: z.string().nullable(),
  body: z.string(),
  bodyHtml: z.string(),
  previewTitle: z.string().nullable(),
  previewText: z.string().nullable(),
  previewImage: imageRefSchema.nullable(),
  media: z.array(ownPostMediaSchema),
  planIds: z.array(z.uuid()),
  people: postPeopleSchema,
  participantIds: z.array(z.uuid()),
  scheduledAt: z.iso.datetime().nullable(),
  publishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  personalDataWarnings: z.array(z.enum(["cpf", "phone", "email", "pixKey"])),
});
export type OwnPost = z.infer<typeof ownPostSchema>;

export const ownPostsResponseSchema = z.object({ posts: z.array(ownPostSchema) });

// --- Leitura pública ------------------------------------------------------------------

export const publicPostMediaSchema = z.object({
  id: z.uuid(),
  kind: z.enum(["IMAGE", "VIDEO"]),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  /** URL da variante média (imagem) ou do arquivo (vídeo). Privada: assinada e curta. */
  url: z.string(),
  expiresAt: z.iso.datetime().nullable(),
  /** Capa do vídeo escolhida pelo criador (variante média, assinada e curta). */
  posterUrl: z.string().nullable(),
});

/**
 * Post para quem lê. Bloqueado (`locked`): sem texto e sem mídia, só a prévia escolhida
 * pelo criador. O servidor decide; o navegador só mostra.
 */
export const publicPostSchema = z.object({
  id: z.uuid(),
  publishedAt: z.iso.datetime(),
  visibility: postVisibilitySchema,
  rating: postRatingSchema,
  locked: z.boolean(),
  /** Planos que liberam o post (visibilidade PLANS); vazio nos outros casos. */
  plans: z.array(z.object({ id: z.uuid(), name: z.string() })),
  title: z.string().nullable(),
  bodyHtml: z.string().nullable(),
  media: z.array(publicPostMediaSchema),
  preview: z
    .object({
      title: z.string().nullable(),
      text: z.string().nullable(),
      imageUrl: z.string().nullable(),
    })
    .nullable(),
});
export type PublicPost = z.infer<typeof publicPostSchema>;

export const creatorPostsQuerySchema = z.object({
  /** Posts publicados antes deste instante (paginação por cursor). */
  before: z.iso.datetime().optional(),
});

export const creatorPostsResponseSchema = z.object({
  posts: z.array(publicPostSchema),
  /** Valor para `before` da próxima página; nulo quando acabou. */
  nextBefore: z.iso.datetime().nullable(),
});
export type CreatorPostsResponse = z.infer<typeof creatorPostsResponseSchema>;

// --- Política de Conteúdo (§15.3) ------------------------------------------------------------

export const contentPolicyStatusSchema = z.object({
  version: z.string(),
  accepted: z.boolean(),
});
export type ContentPolicyStatus = z.infer<typeof contentPolicyStatusSchema>;

export const acceptContentPolicyRequestSchema = z.object({ version: z.string().min(1).max(40) });
