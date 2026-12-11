// Репозиторій фрагментів документів з ембеддингами (pgvector, FR-28)
import { and, cosineDistance, eq, sql } from 'drizzle-orm';
import { db, type Executor } from '../db/index.ts';
import { chunks, files, type NewChunk } from '../db/schema.ts';

export type ChunkMatch = { fileName: string; idx: number; content: string; score: number };

export async function insertMany(values: NewChunk[], ex: Executor = db): Promise<void> {
  if (values.length) await ex.insert(chunks).values(values);
}

/** k найближчих за косинусною відстанню фрагментів з готових файлів діалогу */
export function findNearest(conversationId: number, embedding: number[], k: number): Promise<ChunkMatch[]> {
  const distance = cosineDistance(chunks.embedding, embedding);
  return db.transaction(async (tx) => {
    // HNSW-індекс спільний для всіх діалогів: без ітеративного сканування фільтр за діалогом
    // застосувався б після вибірки 40 найближчих і міг би повернути менше k результатів
    await tx.execute(sql`SET LOCAL hnsw.iterative_scan = relaxed_order`);
    return tx
      .select({ fileName: files.name, idx: chunks.idx, content: chunks.content, score: sql<number>`1 - (${distance})` })
      .from(chunks)
      .innerJoin(files, eq(files.id, chunks.fileId))
      .where(and(eq(files.conversationId, conversationId), eq(files.status, 'ready')))
      .orderBy(distance)
      .limit(k);
  });
}
