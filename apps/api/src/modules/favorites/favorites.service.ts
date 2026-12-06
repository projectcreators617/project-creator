/**
 * Favoritos (§4.3): o usuário salva criadores para voltar depois. Não libera conteúdo e
 * ninguém vê os favoritos de outra pessoa (nem o criador, nem a contagem).
 */
import { FAVORITES_PAGE_SIZE, type FavoritesResponse } from "@pc/contracts";
import type { StorageProvider } from "../../providers/storage/index.js";
import type { Db } from "../../shared/db.js";
import { NotFoundError } from "../../shared/errors.js";
import { visibleCreatorWhere } from "../creators/profile.service.js";
import { creatorCardInclude, toCreatorCard } from "../discovery/discovery.service.js";

export interface FavoritesDeps {
  prisma: Db;
  storage: StorageProvider;
}

async function visibleCreatorId(db: Db, handle: string): Promise<string> {
  const creator = await db.creatorProfile.findFirst({
    where: { handle: handle.toLowerCase(), ...visibleCreatorWhere },
    select: { id: true },
  });
  if (!creator) throw new NotFoundError();
  return creator.id;
}

export async function isFavorite(db: Db, userId: string, handle: string): Promise<boolean> {
  const creatorId = await visibleCreatorId(db, handle);
  const row = await db.favorite.findUnique({
    where: { userId_creatorId: { userId, creatorId } },
    select: { userId: true },
  });
  return row !== null;
}

/** Idempotente: favoritar de novo não muda nada. */
export async function addFavorite(db: Db, userId: string, handle: string): Promise<void> {
  const creatorId = await visibleCreatorId(db, handle);
  await db.favorite.createMany({ data: [{ userId, creatorId }], skipDuplicates: true });
}

export async function removeFavorite(db: Db, userId: string, handle: string): Promise<void> {
  const creatorId = await visibleCreatorId(db, handle);
  await db.favorite.deleteMany({ where: { userId, creatorId } });
}

/** Favoritos mais recentes primeiro. Perfil que deixou de abrir some da lista. */
export async function listFavorites(
  deps: FavoritesDeps,
  userId: string,
  page: number,
): Promise<FavoritesResponse> {
  const rows = await deps.prisma.favorite.findMany({
    where: { userId, creator: visibleCreatorWhere },
    orderBy: [{ createdAt: "desc" }, { creatorId: "asc" }],
    skip: (page - 1) * FAVORITES_PAGE_SIZE,
    take: FAVORITES_PAGE_SIZE + 1,
    include: { creator: { include: creatorCardInclude } },
  });
  return {
    creators: rows
      .slice(0, FAVORITES_PAGE_SIZE)
      .map((row) => toCreatorCard(deps.storage, row.creator)),
    page,
    hasMore: rows.length > FAVORITES_PAGE_SIZE,
  };
}
