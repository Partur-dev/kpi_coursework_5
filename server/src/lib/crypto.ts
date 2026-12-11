// Шифрування секретів у БД (API-ключі провайдерів, заголовки MCP) — AES-256-GCM.
// Ключ — ENCRYPTION_KEY з .env, не з БД: витік лише бази не розкриває ключі провайдерів.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { config } from '../config.ts';

const ALGORITHM = 'aes-256-gcm';

// Формат: v1.<iv>.<tag>.<ciphertext>, усе в base64url. Префікс версії — на випадок зміни алгоритму.
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, config.encryptionKey, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), data].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
}

export function decrypt(stored: string): string {
  const [version, iv, tag, data] = stored.split('.');
  if (version !== 'v1') throw new Error('Невідомий формат зашифрованих даних');
  const decipher = createDecipheriv(ALGORITHM, config.encryptionKey, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}
