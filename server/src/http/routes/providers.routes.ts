// Маршрути /api/providers (FR-23, FR-24) і /api/models (FR-12)
import { Hono } from 'hono';
import { z } from 'zod';
import * as providers from '../../services/providers.service.ts';
import { type AuthEnv, requireAuth } from '../middleware/auth.ts';
import { idParam, json, query } from '../middleware/validate.ts';

const providerFields = z.object({
  name: z.string().trim().min(1, 'Вкажіть назву').max(100),
  type: z.enum(['openai', 'anthropic'], 'Тип має бути openai або anthropic'),
  baseUrl: z
    .url({ protocol: /^https?$/, error: 'Некоректна URL-адреса (лише http/https)' })
    .transform((url) => url.replace(/\/+$/, ''))
    .optional(),
  apiKey: z.string().trim().min(1, 'Вкажіть API-ключ').max(500),
  models: z.array(z.string().trim().min(1).max(200)).max(500).optional(),
});

export const providerRoutes = new Hono<AuthEnv>()
  .use(requireAuth)
  .get('/', async (c) => c.json(await providers.list(c.var.user.id)))
  .post('/', json(providerFields), async (c) => c.json(await providers.create(c.var.user.id, c.req.valid('json')), 201))
  .patch('/:id', idParam, json(providerFields.partial()), async (c) =>
    c.json(await providers.update(c.var.user.id, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/:id', idParam, async (c) => {
    await providers.remove(c.var.user.id, c.req.valid('param').id);
    return c.body(null, 204);
  });

// ?refresh=1 — оминути кеш списків моделей
export const modelRoutes = new Hono<AuthEnv>()
  .use(requireAuth)
  .get('/', query(z.object({ refresh: z.literal('1').optional() })), async (c) =>
    c.json(await providers.catalog(c.var.user.id, c.req.valid('query').refresh === '1')),
  );
