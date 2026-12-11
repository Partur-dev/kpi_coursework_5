// Репозиторій користувачів (FR-02..FR-07, FR-30..FR-33)
import { count, desc, eq, ilike, max, or, sql } from 'drizzle-orm';
import { db, type Executor } from '../db/index.ts';
import { conversations, type NewUser, type User, users } from '../db/schema.ts';
import { likePattern } from '../lib/sql.ts';

/** Поля, які можна віддавати клієнту (без хешу пароля) */
export const publicUserColumns = {
  id: users.id,
  email: users.email,
  name: users.name,
  role: users.role,
  isBlocked: users.isBlocked,
  createdAt: users.createdAt,
};
export type PublicUser = Pick<User, keyof typeof publicUserColumns>;

export function toPublicUser({ passwordHash: _, updatedAt: __, ...user }: User): PublicUser {
  return user;
}

/** Створює користувача. undefined — пошта вже зайнята (унікальний індекс по lower(email)) */
export async function insertIfEmailFree(values: Pick<NewUser, 'email' | 'name' | 'passwordHash'>): Promise<PublicUser | undefined> {
  const [created] = await db.insert(users).values(values).onConflictDoNothing().returning(publicUserColumns);
  return created;
}

export async function findByEmail(email: string): Promise<User | undefined> {
  const [user] = await db.select().from(users).where(eq(users.email, email));
  return user;
}

export async function findById(id: number): Promise<User | undefined> {
  const [user] = await db.select().from(users).where(eq(users.id, id));
  return user;
}

export async function update(
  id: number,
  patch: Partial<Pick<NewUser, 'name' | 'email' | 'passwordHash' | 'isBlocked'>>,
  ex: Executor = db,
): Promise<PublicUser> {
  const [updated] = await ex.update(users).set(patch).where(eq(users.id, id)).returning(publicUserColumns);
  return updated;
}

/** Видалення з каскадом: діалоги, повідомлення, провайдери, файли, вектори */
export async function remove(id: number): Promise<void> {
  await db.delete(users).where(eq(users.id, id));
}

/** Список для адміністратора з кількістю діалогів і останньою активністю; пошук за поштою чи ім'ям */
export function listWithActivity(search?: string) {
  const pattern = search ? likePattern(search) : null;
  return db
    .select({
      ...publicUserColumns,
      conversations: count(conversations.id),
      lastActivity: max(conversations.updatedAt),
    })
    .from(users)
    .leftJoin(conversations, eq(conversations.userId, users.id))
    .where(pattern ? or(ilike(users.email, pattern), ilike(users.name, pattern)) : undefined)
    .groupBy(users.id)
    .orderBy(desc(users.createdAt));
}

/** Видає роль адміністратора; false — користувача з такою поштою немає */
export async function promoteToAdmin(email: string): Promise<boolean> {
  const rows = await db.update(users).set({ role: 'admin' }).where(sql`lower(${users.email}) = ${email.toLowerCase()}`).returning({ id: users.id });
  return rows.length > 0;
}
