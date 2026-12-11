// Фонова індексація файлів (FR-28): текст → нормалізація → чанки → ембеддинги → pgvector.
// Індексація навантажує CPU, тому файли обробляються по одному в черзі.
// Черга в пам'яті процесу; незавершені файли доіндексовуються після перезапуску (resumeIndexing)
import { extname } from 'node:path';
import { transaction } from '../../db/index.ts';
import * as chunksRepo from '../../repositories/chunks.repository.ts';
import * as filesRepo from '../../repositories/files.repository.ts';
import { embedPassages } from './embeddings.ts';
import { extractText, FileProcessingError } from './extraction.ts';
import { chunkText, normalize } from './text.ts';

let queue: Promise<unknown> = Promise.resolve();

export function enqueue(fileId: number): void {
  queue = queue.then(() => indexFile(fileId)).catch((e) => console.error('RAG:', e));
}

/** Після перезапуску сервера ставить у чергу файли, обробку яких перервано */
export async function resumeIndexing(): Promise<void> {
  for (const id of await filesRepo.listProcessingIds()) enqueue(id);
}

async function indexFile(fileId: number): Promise<void> {
  const file = await filesRepo.findById(fileId);
  if (!file || file.status !== 'processing') return; // видалено, поки чекав у черзі
  try {
    const text = normalize(await extractText(file.storagePath, extname(file.name).toLowerCase()));
    if (!text) throw new FileProcessingError('У файлі не знайдено тексту (можливо, це скан без текстового шару)');
    const parts = chunkText(text);
    const vectors = await embedPassages(parts);
    // чанки і статус ready — однією транзакцією, щоб не лишилось напівпроіндексованого файлу (NFR-06)
    await transaction(async (tx) => {
      await chunksRepo.insertMany(parts.map((content, idx) => ({ fileId, idx, content, embedding: vectors[idx] })), tx);
      await filesRepo.markReady(fileId, tx);
    });
  } catch (e) {
    if (!(e instanceof FileProcessingError)) console.error(`RAG: файл ${fileId}:`, e);
    await filesRepo.markFailed(fileId, e instanceof FileProcessingError ? e.message : 'Не вдалося обробити файл');
  }
}
