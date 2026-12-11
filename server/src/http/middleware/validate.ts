// Валідація вхідних даних на межі API (ТЗ 4.2). Помилка — перше повідомлення zod у форматі { error }.
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';

export const json = <T extends z.ZodType>(schema: T) =>
  zValidator('json', schema, (result, c) => {
    if (!result.success) return c.json({ error: result.error.issues[0].message }, 400);
  });

export const query = <T extends z.ZodType>(schema: T) =>
  zValidator('query', schema, (result, c) => {
    if (!result.success) return c.json({ error: result.error.issues[0].message }, 400);
  });

/** Параметри маршруту (ідентифікатори) */
export const params = <T extends z.ZodType>(schema: T) =>
  zValidator('param', schema, (result, c) => {
    if (!result.success) return c.json({ error: 'Некоректний ідентифікатор' }, 400);
  });

/** Додатний цілий ідентифікатор з рядка URL */
export const entityId = z.coerce.number().int().positive();

/** Параметр маршруту :id */
export const idParam = params(z.object({ id: entityId }));
