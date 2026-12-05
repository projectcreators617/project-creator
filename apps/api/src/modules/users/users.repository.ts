import type { Prisma, User } from "@pc/db";
import type { Db } from "../../shared/db.js";

/** Único ponto de acesso às tabelas User e ConsentRecord (PRODUCT_SPEC §3.2). */

export function findActiveUserByEmail(db: Db, email: string): Promise<User | null> {
  return db.user.findFirst({ where: { email, deletedAt: null } });
}

export function findActiveUserById(db: Db, id: string): Promise<User | null> {
  return db.user.findFirst({ where: { id, deletedAt: null } });
}

export function createUser(
  db: Db,
  data: { email: string; passwordHash: string; displayName: string; birthDate: Date },
): Promise<User> {
  return db.user.create({ data });
}

export function markEmailVerified(db: Db, userId: string, at: Date): Promise<User> {
  return db.user.update({ where: { id: userId }, data: { emailVerifiedAt: at } });
}

export function updatePasswordHash(db: Db, userId: string, passwordHash: string): Promise<User> {
  return db.user.update({ where: { id: userId }, data: { passwordHash } });
}

export function recordConsents(
  db: Db,
  userId: string,
  consents: { kind: "TERMS_OF_USE" | "PRIVACY_POLICY" | "AGE_DECLARATION_18"; version: string }[],
  meta: { ipAddress: string | null; userAgent: string | null },
): Promise<Prisma.BatchPayload> {
  return db.consentRecord.createMany({
    data: consents.map((consent) => ({ userId, ...consent, ...meta })),
  });
}
