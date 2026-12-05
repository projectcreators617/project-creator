/**
 * Contratos de criadores: candidatura, convite, perfil e categorias (PRODUCT_SPEC §4, D07).
 * Mensagens de validação em pt-BR, centralizadas aqui.
 */
import { z } from "zod";
import { emailSchema } from "#src/auth";

export const CREATOR_MESSAGES = {
  handleFormat: "Use de 3 a 30 caracteres: letras minúsculas sem acento, números e _.",
  handleReserved: "Este @ é reservado. Escolha outro.",
  pitchRequired: "Conte em poucas linhas o que você pretende publicar.",
  pitchTooShort: "Escreva pelo menos 20 caracteres.",
  pitchTooLong: "O texto pode ter no máximo 2.000 caracteres.",
  categoriesRequired: "Escolha pelo menos uma categoria.",
  categoriesTooMany: "Escolha no máximo 3 categorias.",
  linkLabelRequired: "Dê um nome ao link.",
  linkUrlInvalid: "Informe um endereço completo começando com https://.",
  linksTooMany: "Adicione no máximo 5 links.",
  publicNameRequired: "Informe o nome que aparece no seu perfil.",
  publicNameTooLong: "O nome pode ter no máximo 80 caracteres.",
  bioTooLong: "A bio pode ter no máximo 1.000 caracteres.",
  reasonRequired: "Explique o motivo da recusa: o candidato vai ler.",
} as const;

/**
 * Endereços que confundiriam o usuário com páginas ou equipes da plataforma.
 * O perfil fica em `/@handle`, mas um @ como "suporte" ou "admin" se passaria pela equipe.
 */
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  "admin",
  "administracao",
  "administrador",
  "ajuda",
  "api",
  "assinante",
  "assinantes",
  "assinatura",
  "assinaturas",
  "busca",
  "buscar",
  "catalogo",
  "categoria",
  "categorias",
  "conta",
  "contato",
  "criador",
  "criadores",
  "denuncia",
  "denuncias",
  "descobrir",
  "entrar",
  "equipe",
  "explorar",
  "feed",
  "financeiro",
  "moderacao",
  "moderador",
  "notificacoes",
  "oficial",
  "painel",
  "privacidade",
  "root",
  "seguranca",
  "sistema",
  "sobre",
  "staff",
  "suporte",
  "termos",
]);

export const handleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,30}$/, CREATOR_MESSAGES.handleFormat)
  .refine((value) => !RESERVED_HANDLES.has(value), CREATOR_MESSAGES.handleReserved);

export const categorySlugSchema = z.string().regex(/^[a-z0-9-]{2,40}$/);

/** Link externo do perfil ou da candidatura. Só https: nada de javascript: ou http. */
export const externalLinkSchema = z.object({
  label: z.string().trim().min(1, CREATOR_MESSAGES.linkLabelRequired).max(40),
  url: z
    .string()
    .trim()
    .max(300, CREATOR_MESSAGES.linkUrlInvalid)
    .pipe(z.url({ protocol: /^https$/, error: CREATOR_MESSAGES.linkUrlInvalid })),
});
export type ExternalLink = z.infer<typeof externalLinkSchema>;

/** Teto técnico; o limite vigente vem da configuração `creator.limits` (padrão 5). */
export const externalLinksSchema = z
  .array(externalLinkSchema)
  .max(5, CREATOR_MESSAGES.linksTooMany);

export const creatorCategorySlugsSchema = z
  .array(categorySlugSchema)
  .min(1, CREATOR_MESSAGES.categoriesRequired)
  .max(3, CREATOR_MESSAGES.categoriesTooMany)
  .refine((slugs) => new Set(slugs).size === slugs.length, CREATOR_MESSAGES.categoriesTooMany);

// --- Categorias ---------------------------------------------------------------

export const categorySchema = z.object({ slug: z.string(), name: z.string() });
export type Category = z.infer<typeof categorySchema>;
export const categoriesResponseSchema = z.object({ categories: z.array(categorySchema) });

// --- Candidatura ---------------------------------------------------------------

export const creatorApplicationRequestSchema = z.object({
  desiredHandle: handleSchema,
  pitch: z
    .string()
    .trim()
    .min(1, CREATOR_MESSAGES.pitchRequired)
    .min(20, CREATOR_MESSAGES.pitchTooShort)
    .max(2000, CREATOR_MESSAGES.pitchTooLong),
  links: externalLinksSchema,
  categorySlugs: creatorCategorySlugsSchema,
});
export type CreatorApplicationRequest = z.infer<typeof creatorApplicationRequestSchema>;

export const creatorApplicationStatusSchema = z.enum([
  "PENDING",
  "APPROVED",
  "REJECTED",
  "WITHDRAWN",
]);
export type CreatorApplicationStatus = z.infer<typeof creatorApplicationStatusSchema>;

export const creatorApplicationSchema = z.object({
  id: z.uuid(),
  status: creatorApplicationStatusSchema,
  desiredHandle: z.string(),
  pitch: z.string(),
  links: z.array(externalLinkSchema),
  categorySlugs: z.array(z.string()),
  createdAt: z.iso.datetime(),
  reviewedAt: z.iso.datetime().nullable(),
  /** Motivo da recusa, quando houver. */
  decisionReason: z.string().nullable(),
});
export type CreatorApplication = z.infer<typeof creatorApplicationSchema>;

/** Situação de quem quer virar criador: o que a tela deve mostrar. */
export const creatorStatusResponseSchema = z.object({
  /** Já é criador: @handle do perfil. */
  creatorHandle: z.string().nullable(),
  /** Candidatura mais recente, se houver. */
  application: creatorApplicationSchema.nullable(),
});
export type CreatorStatusResponse = z.infer<typeof creatorStatusResponseSchema>;

// --- Revisão pelo admin -----------------------------------------------------------

export const adminApplicationSchema = creatorApplicationSchema.extend({
  applicant: z.object({ id: z.uuid(), displayName: z.string(), email: z.string() }),
});
export type AdminApplication = z.infer<typeof adminApplicationSchema>;

export const adminApplicationsQuerySchema = z.object({
  status: creatorApplicationStatusSchema.default("PENDING"),
});
export const adminApplicationsResponseSchema = z.object({
  applications: z.array(adminApplicationSchema),
});

export const rejectApplicationRequestSchema = z.object({
  reason: z.string().trim().min(1, CREATOR_MESSAGES.reasonRequired).max(1000),
});

// --- Convite ---------------------------------------------------------------------

export const createInviteRequestSchema = z.object({ email: emailSchema });

export const acceptInviteRequestSchema = z.object({
  token: z.string().min(20).max(200),
  desiredHandle: handleSchema,
});
export type AcceptInviteRequest = z.infer<typeof acceptInviteRequestSchema>;

export const creatorProfileCreatedResponseSchema = z.object({ handle: z.string() });
