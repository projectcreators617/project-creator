/**
 * Central de notificações dentro do app (§11, D20). Cada evento cria o aviso na mesma
 * transação da mudança que o causou; o e-mail, quando existe, segue pela fila de e-mails.
 */
import {
  NOTIFICATIONS_PAGE_SIZE,
  type NotificationType,
  type NotificationsResponse,
} from "@pc/contracts";
import type { Db } from "../../shared/db.js";
import { NotFoundError } from "../../shared/errors.js";

const TITLE_MAX = 120;
const BODY_MAX = 500;

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

export async function notify(
  db: Db,
  input: {
    userId: string;
    type: NotificationType;
    title: string;
    body: string;
    /** Caminho interno do site (ex.: "/criador/verificacao"). */
    link?: string | null;
  },
): Promise<void> {
  const link = input.link ?? null;
  if (link !== null && (!link.startsWith("/") || link.startsWith("//"))) {
    throw new Error("Aviso com endereço externo recusado.");
  }
  await db.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: clip(input.title, TITLE_MAX),
      body: clip(input.body, BODY_MAX),
      link,
    },
  });
}

export function countUnread(db: Db, userId: string): Promise<number> {
  return db.notification.count({ where: { userId, readAt: null } });
}

export async function listNotifications(
  db: Db,
  userId: string,
  before?: string,
): Promise<NotificationsResponse> {
  const rows = await db.notification.findMany({
    where: { userId, ...(before ? { id: { lt: before } } : {}) },
    orderBy: { id: "desc" },
    take: NOTIFICATIONS_PAGE_SIZE + 1,
  });
  const page = rows.slice(0, NOTIFICATIONS_PAGE_SIZE);
  return {
    notifications: page.map((row) => ({
      id: row.id,
      type: row.type,
      title: row.title,
      body: row.body,
      link: row.link,
      readAt: row.readAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    })),
    unreadCount: await countUnread(db, userId),
    nextBefore: rows.length > NOTIFICATIONS_PAGE_SIZE ? (page.at(-1)?.id ?? null) : null,
  };
}

/** Marca um aviso como lido. Aviso de outra pessoa responde como inexistente. */
export async function markRead(db: Db, userId: string, id: string): Promise<number> {
  const found = await db.notification.findFirst({
    where: { id, userId },
    select: { readAt: true },
  });
  if (!found) throw new NotFoundError();
  // Já lido: mantém a data da primeira leitura.
  if (!found.readAt) await db.notification.update({ where: { id }, data: { readAt: new Date() } });
  return countUnread(db, userId);
}

export async function markAllRead(db: Db, userId: string): Promise<number> {
  await db.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
  return 0;
}
