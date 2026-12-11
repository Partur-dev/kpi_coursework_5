// Репозиторій підключень до провайдерів моделей (FR-23, FR-24)
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { type NewProvider, type Provider, providers } from '../db/schema.ts';

const owned = (id: number, userId: number) => and(eq(providers.id, id), eq(providers.userId, userId));

export function listByUser(userId: number): Promise<Provider[]> {
  return db.select().from(providers).where(eq(providers.userId, userId)).orderBy(providers.id);
}

export async function findOwned(id: number, userId: number): Promise<Provider | undefined> {
  const [provider] = await db.select().from(providers).where(owned(id, userId));
  return provider;
}

export async function findById(id: number): Promise<Provider | undefined> {
  const [provider] = await db.select().from(providers).where(eq(providers.id, id));
  return provider;
}

export async function insert(values: NewProvider): Promise<Provider> {
  const [created] = await db.insert(providers).values(values).returning();
  return created;
}

export async function updateOwned(id: number, userId: number, patch: Partial<NewProvider>): Promise<Provider | undefined> {
  const [updated] = await db.update(providers).set(patch).where(owned(id, userId)).returning();
  return updated;
}

/** Діалоги з цим провайдером лишаються (provider_id → NULL) */
export async function removeOwned(id: number, userId: number): Promise<boolean> {
  const rows = await db.delete(providers).where(owned(id, userId)).returning({ id: providers.id });
  return rows.length > 0;
}
