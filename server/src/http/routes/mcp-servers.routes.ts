// Маршрути /api/mcp-servers (FR-25)
import { Hono } from 'hono';
import { z } from 'zod';
import * as mcp from '../../services/mcp.service.ts';
import { type AuthEnv, requireAuth } from '../middleware/auth.ts';
import { idParam, json } from '../middleware/validate.ts';

const serverFields = z.object({
  name: z.string().trim().min(1, 'Вкажіть назву').max(100),
  url: z.url({ protocol: /^https?$/, error: 'Некоректна URL-адреса (лише http/https)' }),
  headers: z.record(z.string().trim().min(1).max(200), z.string().max(4000)).optional(),
  enabled: z.boolean().optional(),
});

export const mcpServerRoutes = new Hono<AuthEnv>()
  .use(requireAuth)
  .get('/', async (c) => c.json(await mcp.list(c.var.user.id)))
  .post('/', json(serverFields), async (c) => c.json(await mcp.create(c.var.user.id, c.req.valid('json')), 201))
  .patch('/:id', idParam, json(serverFields.partial()), async (c) =>
    c.json(await mcp.update(c.var.user.id, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/:id', idParam, async (c) => {
    await mcp.remove(c.var.user.id, c.req.valid('param').id);
    return c.body(null, 204);
  })
  // перевірка підключення: актуальний список інструментів сервера
  .get('/:id/tools', idParam, async (c) => c.json(await mcp.checkTools(c.var.user.id, c.req.valid('param').id)));
