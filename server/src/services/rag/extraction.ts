// Витягування тексту з файлу. Розбір іде в окремому worker-потоці з лімітом пам'яті й часу:
// «zip-бомба» в DOCX чи зламаний PDF вичерпає ресурси лише цього потоку, а не всього сервера.
// ResourceLimits обмежує купу JS, але не ArrayBuffer-и; повна ізоляція — окремий процес з ulimit.
import { Worker } from 'node:worker_threads';

/** Помилка обробки файлу, текст якої можна показати користувачу */
export class FileProcessingError extends Error {}

// 1 млн символів ≈ 1250 чанків ≈ 25 с векторизації на CPU — межа NFR-04 (30 с)
export const MAX_TEXT_CHARS = 1_000_000;
const TIMEOUT_MS = 60_000;
const MEMORY_LIMIT_MB = 512;

export function extractText(path: string, extension: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./extract-worker.ts', import.meta.url), {
      workerData: { path, ext: extension, maxChars: MAX_TEXT_CHARS },
      resourceLimits: { maxOldGenerationSizeMb: MEMORY_LIMIT_MB },
    });
    const timer = setTimeout(() => {
      void worker.terminate();
      reject(new FileProcessingError('Обробка файлу триває задовго'));
    }, TIMEOUT_MS);
    worker.once('message', (text: string) => {
      clearTimeout(timer);
      if (text.length > MAX_TEXT_CHARS) reject(new FileProcessingError('Забагато тексту у файлі (понад 1 млн символів)'));
      else resolve(text);
    });
    // воркер завершився, не відповівши (напр. аварійно) — не чекаємо тайм-ауту; після відповіді reject ні на що не впливає
    worker.once('exit', () => {
      clearTimeout(timer);
      reject(new FileProcessingError('Не вдалося обробити файл'));
    });
    worker.once('error', (e: Error & { code?: string }) => {
      clearTimeout(timer);
      reject(e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new FileProcessingError('Файл завеликий для обробки після розпакування') : e);
    });
  });
}
