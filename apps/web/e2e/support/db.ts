/**
 * Acesso direto ao banco de TESTE nos E2E, só para preparar o que a interface ainda não
 * permite fazer (ex.: promover uma conta a administrador, que não tem tela de propósito).
 */
import { createPrismaClient, type PrismaClient } from "@pc/db";
import { backendEnv } from "./env";

let client: PrismaClient | null = null;

export function testDb(): PrismaClient {
  const url = backendEnv()["DATABASE_URL"] ?? "";
  if (!new URL(url).pathname.endsWith("_test")) {
    throw new Error("Recusado: os E2E só mexem no banco de teste (nome terminado em _test).");
  }
  client ??= createPrismaClient(url);
  return client;
}

export async function promoteToAdmin(
  email: string,
  role: "ADMIN" | "SUPER_ADMIN" = "ADMIN",
  // Padrão: moderação, o que um ADMIN fazia antes dos papéis da Fase 4 (ADR 0028).
  adminRoles: ("SUPPORT" | "MODERATOR" | "FINANCE")[] = role === "ADMIN" ? ["MODERATOR"] : [],
): Promise<void> {
  await testDb().user.update({ where: { email }, data: { role, adminRoles } });
}

/** Torna a conta criadora direto no banco (a aprovação pela tela já tem o próprio teste). */
export async function makeCreator(email: string, handle: string): Promise<void> {
  const db = testDb();
  const user = await db.user.update({ where: { email }, data: { role: "CREATOR" } });
  await db.creatorProfile.create({
    data: { userId: user.id, handle, publicName: "Criadora E2E" },
  });
}

/**
 * Identidade verificada direto no banco (o fluxo de verificação tem tela própria), com o
 * mesmo efeito da aprovação: o perfil fica ativo.
 */
export async function approveKyc(handle: string): Promise<void> {
  await testDb().creatorProfile.update({
    where: { handle },
    data: { kycApprovedAt: new Date(), status: "ACTIVE" },
  });
}

/** Nome, bio e categorias do perfil (a edição pela tela tem o próprio teste). */
export async function setCreatorDetails(
  handle: string,
  details: { publicName: string; bio: string; categorySlugs: string[] },
): Promise<void> {
  const db = testDb();
  const categories = await db.category.findMany({ where: { slug: { in: details.categorySlugs } } });
  await db.creatorProfile.update({
    where: { handle },
    data: {
      publicName: details.publicName,
      bio: details.bio,
      categories: { create: categories.map((category) => ({ categoryId: category.id })) },
    },
  });
}

/** Ids do post e do primeiro arquivo, pelo título (para testar a URL direta da mídia). */
export async function postIdsByTitle(title: string): Promise<{ postId: string; mediaId: string }> {
  const post = await testDb().post.findFirstOrThrow({
    where: { title },
    include: { media: { orderBy: { position: "asc" }, take: 1 } },
  });
  const first = post.media[0];
  if (!first) throw new Error(`Post "${title}" sem mídia.`);
  return { postId: post.id, mediaId: first.mediaId };
}

/** Post público publicado direto no banco (a publicação pela tela tem o próprio teste). */
export async function createPublicPost(handle: string, title: string): Promise<string> {
  const db = testDb();
  const creator = await db.creatorProfile.findUniqueOrThrow({ where: { handle } });
  const post = await db.post.create({
    data: {
      creatorId: creator.id,
      title,
      bodySource: "Texto do post.",
      bodyHtml: "<p>Texto do post.</p>",
      status: "PUBLISHED",
      visibility: "PUBLIC",
      publishedAt: new Date(),
    },
  });
  return post.id;
}

/** Plano com preço, direto no banco (a criação pela tela tem o próprio teste). */
export async function createPlan(handle: string, name: string, amountCents: number) {
  const db = testDb();
  const creator = await db.creatorProfile.findUniqueOrThrow({ where: { handle } });
  return db.plan.create({
    data: {
      creatorId: creator.id,
      name,
      benefits: ["Posts exclusivos"],
      prices: { create: { amountCents } },
    },
  });
}

/** Post exclusivo de um plano, publicado direto no banco, com prévia. */
export async function createPlanPost(handle: string, planId: string, title: string) {
  const db = testDb();
  const creator = await db.creatorProfile.findUniqueOrThrow({ where: { handle } });
  return db.post.create({
    data: {
      creatorId: creator.id,
      title,
      bodySource: "Texto exclusivo do plano.",
      bodyHtml: "<p>Texto exclusivo do plano.</p>",
      previewTitle: `Prévia: ${title}`,
      status: "PUBLISHED",
      visibility: "PLANS",
      publishedAt: new Date(),
      plans: { create: [{ planId }] },
    },
  });
}

/**
 * A fila do admin mostra as 100 candidaturas pendentes mais antigas. Sobras de rodadas
 * anteriores (mais de 10 minutos) saem da fila para não esconder a do teste.
 */
export async function withdrawStaleApplications(): Promise<void> {
  await testDb().creatorApplication.updateMany({
    where: { status: "PENDING", createdAt: { lt: new Date(Date.now() - 10 * 60_000) } },
    data: { status: "WITHDRAWN" },
  });
}

/**
 * Post retirado pela moderação direto no banco, como se `moderatorEmail` tivesse decidido a
 * denúncia (a decisão pela tela tem o próprio teste). Devolve o protocolo da denúncia.
 */
export async function removeByModeration(
  handle: string,
  title: string,
  moderatorEmail: string,
): Promise<string> {
  const db = testDb();
  const creator = await db.creatorProfile.findUniqueOrThrow({ where: { handle } });
  const moderator = await db.user.findUniqueOrThrow({ where: { email: moderatorEmail } });
  const post = await db.post.update({
    where: { id: await createPublicPost(handle, title) },
    data: { status: "REMOVED_BY_MODERATION" },
  });
  const protocol = `DEN-${new Date().getFullYear()}-${String(Date.now()).slice(-8)}`;
  await db.report.create({
    data: {
      protocol,
      targetType: "POST",
      creatorId: creator.id,
      postId: post.id,
      category: "PRIVACY",
      priority: 2,
      description: "O post mostra dados pessoais de outra pessoa.",
      status: "RESOLVED",
      resolvedAt: new Date(),
      resolution: "REMOVE_POST",
      resolutionNote: "Exposição de dados pessoais de terceiros",
      resolvedByUserId: moderator.id,
    },
  });
  return protocol;
}

/** Desliga o cadastro só para convidados (o banco de teste é compartilhado pela suíte). */
export async function resetInviteOnly(): Promise<void> {
  await testDb().featureFlag.updateMany({
    where: { key: "signup_invite_only" },
    data: { enabled: false },
  });
}
