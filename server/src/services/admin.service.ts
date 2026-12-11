// Адміністрування: користувачі (FR-31..FR-33) і журнал помилок генерації (FR-34)
import { transaction } from '../db/index.ts';
import { ForbiddenError, NotFoundError } from '../errors.ts';
import * as conversationsRepo from '../repositories/conversations.repository.ts';
import * as errorsRepo from '../repositories/generation-errors.repository.ts';
import * as sessionsRepo from '../repositories/sessions.repository.ts';
import * as usersRepo from '../repositories/users.repository.ts';
import { generations } from './chat/generation-registry.ts';
import * as storage from './rag/storage.ts';

// Інших адміністраторів (і себе) не можна заблокувати чи видалити — так адміністратор
// не позбавить систему керування випадково або навмисно.
async function getManageableUser(id: number) {
  const user = await usersRepo.findById(id);
  if (!user) throw new NotFoundError('Користувача не знайдено');
  if (user.role === 'admin') throw new ForbiddenError('Дії над обліковими записами адміністраторів заборонені');
  return user;
}

/** Користувачі з основною інформацією; пошук за поштою чи ім'ям (FR-31) */
export function listUsers(search?: string) {
  return usersRepo.listWithActivity(search);
}

/** Блокування / розблокування (FR-32). Блокування одразу завершує всі сесії і генерації користувача. */
export async function setBlocked(id: number, isBlocked: boolean) {
  const user = await getManageableUser(id);
  if (isBlocked) await stopGenerations(user.id);
  return transaction(async (tx) => {
    const updated = await usersRepo.update(user.id, { isBlocked }, tx);
    if (isBlocked) await sessionsRepo.removeAllForUser(user.id, undefined, tx);
    return { id: updated.id, email: updated.email, isBlocked: updated.isBlocked };
  });
}

/** Видалення облікового запису (FR-33; підтвердження — на клієнті). Дані видаляються каскадом,
 *  записи журналу помилок лишаються знеособленими. */
export async function deleteUser(id: number): Promise<void> {
  const user = await getManageableUser(id);
  await stopGenerations(user.id);
  await usersRepo.remove(user.id);
  await storage.removeUserDir(user.id);
}

export function listErrors(filters: errorsRepo.ErrorLogFilters) {
  return errorsRepo.search(filters);
}

async function stopGenerations(userId: number) {
  for (const conversationId of await conversationsRepo.listIdsByUser(userId)) generations.stop(conversationId);
}
