// Репозиторій діалогів (FR-08..FR-14)
import { and, desc, eq, exists, ilike, or } from 'drizzle-orm';
import { db, type Executor } from '../db/index.ts';
import { type Conversation, conversations, messages, type NewConversation } from '../db/schema.ts';
import { likePattern } from '../lib/sql.ts';

/** Діалоги користувача за останньою активністю (FR-09); пошук за назвою і текстом повідомлень (FR-10) */
export function listByUser(userId: number, search?: string) {
  const pattern = search ? likePattern(search) : null;
  const matchesSearch = pattern
    ? or(
        ilike(conversations.title, pattern),
        exists(
          db
            .select({ one: messages.id })
            .from(messages)
            .where(and(eq(messages.conversationId, conversations.id), ilike(messages.content, pattern))),
        ),
      )
    : undefined;
  return db
    .select({
      id: conversations.id,
      title: conversations.title,
      providerId: conversations.providerId,
      model: conversations.model,
      updatedAt: conversations.updatedAt,
    })
    .from(conversations)
    .where(and(eq(conversations.userId, userId), matchesSearch))
    .orderBy(desc(conversations.updatedAt));
}

export async function findOwned(id: number, userId: number): Promise<Conversation | undefined> {
  const [conversation] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)));
  return conversation;
}

export async function insert(values: NewConversation): Promise<Conversation> {
  const [created] = await db.insert(conversations).values(values).returning();
  return created;
}

export async function update(id: number, patch: Partial<NewConversation>, ex: Executor = db): Promise<Conversation> {
  const [updated] = await ex.update(conversations).set(patch).where(eq(conversations.id, id)).returning();
  return updated;
}

/** Позначає активність у діалозі — за нею сортується список (FR-09) */
export async function touch(id: number, ex: Executor = db): Promise<void> {
  await ex.update(conversations).set({ updatedAt: new Date() }).where(eq(conversations.id, id));
}

/** Видалення з каскадом: повідомлення, файли, вектори */
export async function remove(id: number): Promise<void> {
  await db.delete(conversations).where(eq(conversations.id, id));
}

export async function listIdsByUser(userId: number): Promise<number[]> {
  const rows = await db.select({ id: conversations.id }).from(conversations).where(eq(conversations.userId, userId));
  return rows.map((r) => r.id);
}
