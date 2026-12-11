// Допоміжні функції для роботи з PostgreSQL

/** Шаблон ILIKE «містить»: %, _ і \ із запиту користувача шукаються буквально */
export const likePattern = (query: string) => `%${query.replace(/[\\%_]/g, '\\$&')}%`;

/** Порушення унікального обмеження (код 23505), напр. повторна пошта */
export function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return (err.cause ?? err)?.code === '23505';
}
