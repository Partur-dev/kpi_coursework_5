// Витягування тексту з файлу в окремому worker-потоці (запускається з extraction.ts).
// Розбір PDF/DOCX ізольовано від основного процесу: «zip-бомба» чи зламаний PDF
// вичерпає пам'ять або час лише цього потоку, а не всього сервера.
import { readFile } from 'node:fs/promises';
import { parentPort, workerData } from 'node:worker_threads';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';

async function extract(buf: Buffer, ext: string): Promise<string> {
  if (ext === '.pdf') {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    try {
      return (await extractText(pdf, { mergePages: true })).text;
    } finally {
      await pdf.loadingTask.destroy();
    }
  }
  if (ext === '.docx') return (await mammoth.extractRawText({ buffer: buf })).value;
  return new TextDecoder('utf-8', { fatal: true }).decode(buf); // кине помилку на бінарних даних
}

const { path, ext, maxChars } = workerData as { path: string; ext: string; maxChars: number };
const text = await extract(await readFile(path), ext);
// +1 символ — щоб основний потік знав, що ліміт перевищено, не копіюючи весь текст
parentPort!.postMessage(text.slice(0, maxChars + 1));
