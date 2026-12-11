// Конфігурація із змінних середовища (.env). Перевіряється один раз під час старту:
// без обов'язкових значень сервер не запуститься, замість того щоб упасти на першому запиті.
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const env = z
  .object({
    DATABASE_URL: z.string('DATABASE_URL не задано').min(1, 'DATABASE_URL не задано'),
    PORT: z.coerce.number().int().positive().default(3000),
    // ключ шифрування секретів у БД: 32 байти в base64 (openssl rand -base64 32)
    ENCRYPTION_KEY: z
      .string('ENCRYPTION_KEY не задано')
      .transform((value) => Buffer.from(value, 'base64'))
      .refine((key) => key.length === 32, 'ENCRYPTION_KEY має бути 32 байти в base64 (openssl rand -base64 32)'),
    // 1 — сервер стоїть за reverse proxy: IP клієнта береться з X-Forwarded-For
    TRUST_PROXY: z.enum(['0', '1']).default('0'),
    NODE_ENV: z.string().default('development'),
  })
  .safeParse(process.env);

if (!env.success) throw new Error(`Некоректна конфігурація: ${env.error.issues.map((i) => i.message).join('; ')}`);

const serverRoot = new URL('../', import.meta.url);

export const config = {
  databaseUrl: env.data.DATABASE_URL,
  port: env.data.PORT,
  encryptionKey: env.data.ENCRYPTION_KEY,
  trustProxy: env.data.TRUST_PROXY === '1',
  isProduction: env.data.NODE_ENV === 'production',
  /** завантажені користувачами файли бази знань */
  uploadDir: fileURLToPath(new URL('uploads/', serverRoot)),
  /** кеш локальної моделі ембеддингів */
  modelsDir: fileURLToPath(new URL('models/', serverRoot)),
  /** зібраний клієнт (pnpm build), який сервер віддає в production */
  clientDist: fileURLToPath(new URL('../client/dist/', serverRoot)),
} as const;
