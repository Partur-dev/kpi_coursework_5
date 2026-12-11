// Надає роль адміністратора зареєстрованому користувачу: pnpm make-admin user@example.com
// (через API цього зробити не можна навмисно — перший адміністратор призначається на сервері).
import { db } from '../src/db/index.ts';
import { promoteToAdmin } from '../src/repositories/users.repository.ts';

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.error('Використання: pnpm make-admin <email>');
  process.exit(1);
}
const promoted = await promoteToAdmin(email);
await db.$client.end();
if (!promoted) {
  console.error(`Користувача ${email} не знайдено — спершу зареєструйтеся`);
  process.exit(1);
}
console.log(`${email} тепер адміністратор`);
