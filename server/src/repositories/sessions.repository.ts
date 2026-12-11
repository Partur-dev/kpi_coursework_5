// Репозиторій сесій. У БД зберігається лише SHA-256 токена (NFR-09).
import { and, eq, gt, lt, ne, sql } from 'drizzle-orm';
import { db, type Executor } from '../db/index.ts';
import { sessions, users } from '../db/schema.ts';
import { type PublicUser, publicUserColumns } from './users.repository.ts';

export async function insert(values: { tokenHash: string; userId: number; expiresAt: Date }): Promise<void> {
  await db.insert(sessions).values(values);
}

/** Власник дійсної (не простроченої) сесії */
export async function findActiveUser(tokenHash: string): Promise<PublicUser | undefined> {
  const [user] = await db
    .select(publicUserColumns)
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, sql`now()`)));
  return user;
}

export async function remove(tokenHash: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export async function removeExpired(): Promise<void> {
  await db.delete(sessions).where(lt(sessions.expiresAt, sql`now()`));
}

/** Завершує всі сесії користувача, крім except (поточної) */
export async function removeAllForUser(userId: number, except?: string, ex: Executor = db): Promise<void> {
  await ex.delete(sessions).where(and(eq(sessions.userId, userId), except ? ne(sessions.tokenHash, except) : undefined));
}
