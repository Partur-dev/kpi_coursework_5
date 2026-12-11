// Сховище файлів бази знань на диску. Ім'я файлу — UUID (без шляхів з імені файлу користувача,
// тож path traversal неможливий); оригінальна назва зберігається лише в БД.
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { config } from '../../config.ts';

const userDir = (userId: number) => `${config.uploadDir}${userId}/`;

/** Зберігає вміст і повертає шлях у сховищі */
export async function save(userId: number, extension: string, data: Buffer): Promise<string> {
  const dir = userDir(userId);
  await mkdir(dir, { recursive: true });
  const path = `${dir}${randomUUID()}${extension}`;
  await writeFile(path, data);
  return path;
}

export async function removeFiles(paths: string[]): Promise<void> {
  await Promise.all(paths.map((p) => rm(p, { force: true })));
}

export function removeUserDir(userId: number): Promise<void> {
  return rm(userDir(userId), { recursive: true, force: true });
}
