// Застосовує міграції з ./drizzle (pnpm db:migrate). Кожна міграція виконується в транзакції.
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db } from './index.ts';

await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
await db.$client.end();
console.log('migrations applied');
