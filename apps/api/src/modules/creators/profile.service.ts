/**
 * Perfil do criador (§4.1, §4.2): edição pelo próprio criador e leitura pública em
 * `/@handle`. A página pública só mostra o que o criador escolheu publicar: nunca e-mail,
 * id de usuário ou dados de verificação.
 */
import {
  externalLinkSchema,
  type OwnCreatorProfile,
  type PublicCreator,
  type UpdateCreatorProfileRequest,
} from "@pc/contracts";
import type { MediaAsset, Prisma } from "@pc/db";
import { z } from "zod";
import type { StorageProvider } from "../../providers/storage/index.js";
import type { Db, RequestMeta } from "../../shared/db.js";
import { ForbiddenError, NotFoundError, ValidationError } from "../../shared/errors.js";
import type { AuthContext } from "../auth/auth.plugin.js";
import { recordAudit } from "../audit/audit.service.js";
import { removeObjects, variantsOf } from "../media/media.service.js";
import {
  assertLinksWithinLimit,
  getCreatorLimits,
  resolveCategoryIds,
  type CreatorDeps,
} from "./creators.service.js";

const IMAGE_NOT_READY = "Escolha uma imagem enviada por você e já processada.";

const profileInclude = {
  avatar: true,
  cover: true,
  categories: { include: { category: true } },
} satisfies Prisma.CreatorProfileInclude;

type ProfileRow = Prisma.CreatorProfileGetPayload<{ include: typeof profileInclude }>;

const linksOf = (value: unknown) => z.array(externalLinkSchema).catch([]).parse(value);

/** Endereço público estável de uma variante (avatar e capa ficam no bucket público). */
export function imageUrl(
  storage: StorageProvider,
  asset: MediaAsset | null,
  variant: "thumb" | "medium",
): string | null {
  if (!asset || asset.status !== "READY" || asset.bucket !== "PUBLIC") return null;
  const key = variantsOf(asset)[variant]?.key;
  return key ? storage.publicUrl(key) : null;
}

function profileImage(
  storage: StorageProvider,
  asset: MediaAsset | null,
  variant: "thumb" | "medium",
) {
  const url = imageUrl(storage, asset, variant);
  return asset && url ? { id: asset.id, url } : null;
}

function toOwnProfile(storage: StorageProvider, row: ProfileRow): OwnCreatorProfile {
  return {
    handle: row.handle,
    publicName: row.publicName,
    bio: row.bio,
    links: linksOf(row.links),
    categorySlugs: row.categories.map(({ category }) => category.slug),
    showSubscriberCount: row.showSubscriberCount,
    status: row.status,
    kycApproved: row.kycApprovedAt !== null,
    avatar: profileImage(storage, row.avatar, "thumb"),
    cover: profileImage(storage, row.cover, "medium"),
  };
}

async function loadOwnProfile(db: Db, userId: string): Promise<ProfileRow> {
  const row = await db.creatorProfile.findUnique({ where: { userId }, include: profileInclude });
  // Quem não é criador não tem perfil: 403 (a pessoa sabe que não é criadora).
  if (!row) throw new ForbiddenError();
  return row;
}

export async function getOwnProfile(
  deps: Pick<CreatorDeps, "prisma" | "storage">,
  auth: AuthContext,
): Promise<OwnCreatorProfile> {
  return toOwnProfile(deps.storage, await loadOwnProfile(deps.prisma, auth.userId));
}

/** Imagem escolhida para avatar ou capa: precisa ser do criador, pronta e do tipo certo. */
async function assertProfileImage(
  db: Db,
  userId: string,
  assetId: string,
  purpose: "AVATAR" | "COVER",
  field: string,
): Promise<void> {
  const asset = await db.mediaAsset.findUnique({ where: { id: assetId } });
  if (!asset || asset.ownerId !== userId || asset.status !== "READY" || asset.purpose !== purpose) {
    throw new ValidationError([{ field, message: IMAGE_NOT_READY }]);
  }
}

export async function updateOwnProfile(
  deps: Pick<CreatorDeps, "prisma" | "storage">,
  auth: AuthContext,
  input: UpdateCreatorProfileRequest,
  meta: RequestMeta,
): Promise<OwnCreatorProfile> {
  const { prisma, storage } = deps;
  const { profile, replaced } = await prisma.$transaction(async (tx) => {
    const current = await loadOwnProfile(tx, auth.userId);
    if (current.status === "SUSPENDED" || current.status === "CLOSED") {
      throw new ForbiddenError("account_unavailable");
    }
    const limits = await getCreatorLimits(tx);
    if (input.links) assertLinksWithinLimit(input.links, limits, "body.links");
    const categoryIds = input.categorySlugs
      ? await resolveCategoryIds(tx, input.categorySlugs, limits)
      : undefined;
    if (input.avatarId) {
      await assertProfileImage(tx, auth.userId, input.avatarId, "AVATAR", "body.avatarId");
    }
    if (input.coverId) {
      await assertProfileImage(tx, auth.userId, input.coverId, "COVER", "body.coverId");
    }

    const data: Prisma.CreatorProfileUpdateInput = {};
    if (input.publicName !== undefined) data.publicName = input.publicName;
    if (input.bio !== undefined) data.bio = input.bio;
    if (input.links !== undefined) data.links = input.links;
    if (input.showSubscriberCount !== undefined) {
      data.showSubscriberCount = input.showSubscriberCount;
    }
    if (input.avatarId !== undefined) {
      data.avatar = input.avatarId ? { connect: { id: input.avatarId } } : { disconnect: true };
    }
    if (input.coverId !== undefined) {
      data.cover = input.coverId ? { connect: { id: input.coverId } } : { disconnect: true };
    }
    if (categoryIds) {
      data.categories = {
        deleteMany: {},
        create: categoryIds.map((categoryId) => ({ categoryId })),
      };
    }

    const updated = await tx.creatorProfile.update({
      where: { id: current.id },
      data,
      include: profileInclude,
    });

    // Imagem trocada ou retirada deixa de existir: não fica guardada sem uso.
    const replacedAssets = [
      input.avatarId !== undefined && current.avatar?.id !== input.avatarId ? current.avatar : null,
      input.coverId !== undefined && current.cover?.id !== input.coverId ? current.cover : null,
    ].filter((asset): asset is MediaAsset => asset !== null);
    if (replacedAssets.length > 0) {
      await tx.mediaAsset.updateMany({
        where: { id: { in: replacedAssets.map((asset) => asset.id) } },
        data: { status: "DELETED", deletedAt: new Date() },
      });
    }

    await recordAudit(
      tx,
      {
        action: "creator.profile.updated",
        actorType: "USER",
        actorUserId: auth.userId,
        resourceType: "CreatorProfile",
        resourceId: current.id,
        // Só os nomes dos campos: o conteúdo já está no próprio perfil.
        after: { fields: Object.keys(input).sort() },
      },
      meta,
    );
    return { profile: updated, replaced: replacedAssets };
  });

  for (const asset of replaced) await removeObjects(storage, asset);
  return toOwnProfile(storage, profile);
}

/** Perfis que podem ser vistos por qualquer pessoa. Suspenso ou encerrado: 404. */
/** Perfis que abrem pelo link (em configuração ou ativos). */
export const VISIBLE_STATUSES = ["ONBOARDING", "ACTIVE"] as const;

/** Filtro Prisma do perfil que abre pelo link, com a conta ativa. */
export const visibleCreatorWhere = {
  status: { in: [...VISIBLE_STATUSES] },
  user: { status: "ACTIVE", deletedAt: null },
} satisfies Prisma.CreatorProfileWhereInput;

export async function getPublicCreator(
  deps: Pick<CreatorDeps, "prisma" | "storage">,
  handle: string,
): Promise<PublicCreator> {
  const row = await deps.prisma.creatorProfile.findUnique({
    where: { handle: handle.toLowerCase() },
    include: { ...profileInclude, user: { select: { status: true, deletedAt: true } } },
  });
  if (
    !row ||
    !(VISIBLE_STATUSES as readonly string[]).includes(row.status) ||
    row.user.status !== "ACTIVE" ||
    row.user.deletedAt
  ) {
    throw new NotFoundError();
  }
  return {
    handle: row.handle,
    publicName: row.publicName,
    bio: row.bio,
    links: linksOf(row.links),
    categories: row.categories
      .filter(({ category }) => category.active)
      .sort((a, b) => a.category.sortOrder - b.category.sortOrder)
      .map(({ category }) => ({ slug: category.slug, name: category.name })),
    avatarUrl: imageUrl(deps.storage, row.avatar, "thumb"),
    coverUrl: imageUrl(deps.storage, row.cover, "medium"),
    onboarding: row.status === "ONBOARDING",
  };
}
