// Репозиторій журналу помилок генерації (FR-34)
import { and, desc, eq, gte, ilike, lte } from 'drizzle-orm';
import { db, type Executor } from '../db/index.ts';
import { type GenerationErrorType, generationErrors, type NewGenerationError, users } from '../db/schema.ts';
import { likePattern } from '../lib/sql.ts';

export type ErrorLogFilters = {
  provider?: string; // частина назви провайдера
  type?: GenerationErrorType;
  from?: Date;
  to?: Date;
  limit: number;
  offset: number;
};

export async function insertMany(values: NewGenerationError[], ex: Executor = db): Promise<void> {
  if (values.length) await ex.insert(generationErrors).values(values);
}

/** Сторінка журналу (нові спершу) і загальна кількість записів під фільтр */
export async function search(f: ErrorLogFilters) {
  const where = and(
    f.provider ? ilike(generationErrors.providerName, likePattern(f.provider)) : undefined,
    f.type ? eq(generationErrors.errorType, f.type) : undefined,
    f.from ? gte(generationErrors.createdAt, f.from) : undefined,
    f.to ? lte(generationErrors.createdAt, f.to) : undefined,
  );
  const [items, total] = await Promise.all([
    db
      .select({
        id: generationErrors.id,
        createdAt: generationErrors.createdAt,
        userId: generationErrors.userId,
        userEmail: users.email, // null, якщо користувача вже видалено
        conversationId: generationErrors.conversationId,
        providerName: generationErrors.providerName,
        providerType: generationErrors.providerType,
        model: generationErrors.model,
        errorType: generationErrors.errorType,
        message: generationErrors.message,
      })
      .from(generationErrors)
      .leftJoin(users, eq(users.id, generationErrors.userId))
      .where(where)
      .orderBy(desc(generationErrors.createdAt), desc(generationErrors.id))
      .limit(f.limit)
      .offset(f.offset),
    db.$count(generationErrors, where),
  ]);
  return { items, total };
}
