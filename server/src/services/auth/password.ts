// Хешування паролів (NFR-08)
// Scrypt із node:crypto замість bcrypt — та сама категорія (повільний KDF із сіллю), без залежностей
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

// Для неіснуючого користувача все одно рахуємо хеш, щоб час відповіді не видавав, чи є такий акаунт
let dummyHash: Promise<string> | undefined;

/** Перевіряє пароль за сталий час; stored не задано — порівняння з фіктивним хешем (завжди false) */
export async function verifyPassword(password: string, stored: string | undefined): Promise<boolean> {
  const [, salt, hash] = (stored ?? (await (dummyHash ??= hashPassword('dummy-password')))).split('$');
  const expected = Buffer.from(hash, 'base64');
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(actual, expected) && stored !== undefined;
}
