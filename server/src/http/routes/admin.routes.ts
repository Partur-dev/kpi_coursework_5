// Маршрути /api/admin — лише для ролі admin (FR-30..FR-34, NFR-12)
import { Hono } from 'hono';
import { z } from 'zod';
import { errorType } from '../../db/schema.ts';
import * as admin from '../../services/admin.service.ts';
import { type AuthEnv, requireAdmin, requireAuth } from '../middleware/auth.ts';
import { idParam, json, query } from '../middleware/validate.ts';

const errorFilters = z.object({
  provider: z.string().trim().max(100).optional(),
  type: z.enum(errorType.enumValues).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const adminRoutes = new Hono<AuthEnv>()
  .use(requireAuth, requireAdmin)
  .get('/users', query(z.object({ q: z.string().trim().max(200).optional() })), async (c) => c.json(await admin.listUsers(c.req.valid('query').q)))
  .patch('/users/:id', idParam, json(z.object({ isBlocked: z.boolean() })), async (c) =>
    c.json(await admin.setBlocked(c.req.valid('param').id, c.req.valid('json').isBlocked)),
  )
  .delete('/users/:id', idParam, async (c) => {
    await admin.deleteUser(c.req.valid('param').id);
    return c.body(null, 204);
  })
  .get('/errors', query(errorFilters), async (c) => c.json(await admin.listErrors(c.req.valid('query'))));
