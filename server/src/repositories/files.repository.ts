// Репозиторій файлів бази знань діалогу (FR-26..FR-29)
import { and, asc, eq } from 'drizzle-orm';
import { db, type Executor } from '../db/index.ts';
import { files, type NewStoredFile, type StoredFile } from '../db/schema.ts';

/** Поля для клієнта: без шляху у сховищі */
const publicColumns = {
  id: files.id,
  name: files.name,
  mimeType: files.mimeType,
  sizeBytes: files.sizeBytes,
  status: files.status,
  error: files.error,
  createdAt: files.createdAt,
};
export type PublicFile = Pick<StoredFile, keyof typeof publicColumns>;

export function listPublic(conversationId: number): Promise<PublicFile[]> {
  return db.select(publicColumns).from(files).where(eq(files.conversationId, conversationId)).orderBy(asc(files.id));
}

export function insertMany(values: NewStoredFile[]): Promise<PublicFile[]> {
  return db.insert(files).values(values).returning(publicColumns);
}

export async function findById(id: number): Promise<StoredFile | undefined> {
  const [file] = await db.select().from(files).where(eq(files.id, id));
  return file;
}

export async function markReady(id: number, ex: Executor = db): Promise<void> {
  await ex.update(files).set({ status: 'ready', error: null }).where(eq(files.id, id));
}

export async function markFailed(id: number, error: string): Promise<void> {
  await db.update(files).set({ status: 'error', error }).where(eq(files.id, id));
}

/** Видаляє файл діалогу (вектори — каскадом); повертає шлях у сховищі або undefined */
export async function removeFromConversation(fileId: number, conversationId: number): Promise<string | undefined> {
  const [row] = await db
    .delete(files)
    .where(and(eq(files.id, fileId), eq(files.conversationId, conversationId)))
    .returning({ storagePath: files.storagePath });
  return row?.storagePath;
}

export async function listStoragePaths(conversationId: number): Promise<string[]> {
  const rows = await db.select({ path: files.storagePath }).from(files).where(eq(files.conversationId, conversationId));
  return rows.map((r) => r.path);
}

export async function listProcessingIds(): Promise<number[]> {
  const rows = await db.select({ id: files.id }).from(files).where(eq(files.status, 'processing'));
  return rows.map((r) => r.id);
}

export async function hasReadyFiles(conversationId: number): Promise<boolean> {
  const [row] = await db
    .select({ id: files.id })
    .from(files)
    .where(and(eq(files.conversationId, conversationId), eq(files.status, 'ready')))
    .limit(1);
  return !!row;
}
