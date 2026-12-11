// RAG Service: файли бази знань діалогу — завантаження, список, видалення (FR-27, FR-29)
import { extname } from 'node:path';
import { NotFoundError, ValidationError } from '../../errors.ts';
import * as filesRepo from '../../repositories/files.repository.ts';
import * as conversations from '../conversations.service.ts';
import { enqueue } from './indexer.ts';
import * as storage from './storage.ts';

export const UPLOAD_LIMITS = {
  maxFileSize: 10 * 1024 * 1024, // NFR-04: документи до 10 МБ
  maxFilesPerUpload: 5,
};

export const SUPPORTED_TYPES: Record<string, string> = {
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/** Перевірка вмісту, а не лише розширення: PDF починається з %PDF, DOCX — це ZIP (PK) */
function contentMatchesType(data: Buffer, extension: string): boolean {
  if (extension === '.pdf') return data.subarray(0, 5).toString('latin1') === '%PDF-';
  if (extension === '.docx') return data[0] === 0x50 && data[1] === 0x4b;
  return !data.includes(0); // нуль-байти — ознака бінарного файлу
}

export async function list(userId: number, conversationId: number) {
  const conversation = await conversations.getOwned(userId, conversationId);
  return filesRepo.listPublic(conversation.id);
}

/** Завантаження одного або кількох файлів. Файли одразу повертаються зі статусом processing,
 *  а векторизація йде у фоні (FR-28). */
export async function upload(userId: number, conversationId: number, uploaded: File[]): Promise<filesRepo.PublicFile[]> {
  const conversation = await conversations.getOwned(userId, conversationId);
  if (!uploaded.length) throw new ValidationError('Оберіть файл для завантаження');
  if (uploaded.length > UPLOAD_LIMITS.maxFilesPerUpload)
    throw new ValidationError(`Не більше ${UPLOAD_LIMITS.maxFilesPerUpload} файлів за раз`);

  // спершу перевіряємо всі файли (ТЗ 4.2: формат і розмір), щоб не зберегти лише частину
  const accepted: { name: string; extension: string; data: Buffer }[] = [];
  for (const file of uploaded) {
    const extension = extname(file.name).toLowerCase();
    if (!SUPPORTED_TYPES[extension])
      throw new ValidationError(`«${file.name}»: непідтримуваний формат. Дозволено: ${Object.keys(SUPPORTED_TYPES).join(', ')}`);
    if (file.size === 0) throw new ValidationError(`«${file.name}»: файл порожній`);
    if (file.size > UPLOAD_LIMITS.maxFileSize) throw new ValidationError(`«${file.name}»: файл більший за 10 МБ`);
    const data = Buffer.from(await file.arrayBuffer());
    if (!contentMatchesType(data, extension)) throw new ValidationError(`«${file.name}»: вміст не відповідає формату ${extension}`);
    accepted.push({ name: file.name.slice(0, 255), extension, data });
  }

  const stored = await Promise.all(
    accepted.map(async (f) => ({
      conversationId: conversation.id,
      name: f.name,
      mimeType: SUPPORTED_TYPES[f.extension],
      sizeBytes: f.data.length,
      storagePath: await storage.save(userId, f.extension, f.data),
    })),
  );
  let rows: filesRepo.PublicFile[];
  try {
    rows = await filesRepo.insertMany(stored);
  } catch (e) {
    await storage.removeFiles(stored.map((s) => s.storagePath));
    throw e;
  }
  for (const row of rows) enqueue(row.id);
  return rows;
}

/** Видалення файлу разом з усіма його векторами (FR-29; чанки — каскадом) */
export async function remove(userId: number, conversationId: number, fileId: number): Promise<void> {
  const conversation = await conversations.getOwned(userId, conversationId);
  const storagePath = await filesRepo.removeFromConversation(fileId, conversation.id);
  if (!storagePath) throw new NotFoundError('Файл не знайдено');
  await storage.removeFiles([storagePath]);
}
