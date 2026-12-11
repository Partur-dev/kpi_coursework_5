// Chat Controller: маршрути /api/conversations — діалоги (FR-08..FR-14) і повідомлення (FR-15..FR-22).
// Дії, що запускають генерацію, відповідають потоком Server-Sent Events (див. services/chat/generation.ts).
import { Hono } from 'hono';
import { z } from 'zod';
import * as chat from '../../services/chat/chat.service.ts';
import * as conversations from '../../services/conversations.service.ts';
import { type AuthEnv, requireAuth } from '../middleware/auth.ts';
import { entityId, idParam, json, params, query } from '../middleware/validate.ts';
import { streamGeneration } from '../sse.ts';

const settings = z.object({
  temperature: z.number().min(0).max(2).optional(),
  topP: z.number().min(0).max(1).optional(),
  maxTokens: z.number().int().min(1).max(1_000_000).optional(),
  systemPrompt: z.string().max(20_000).optional(),
  thinking: z.boolean().optional(),
  tools: z.boolean().optional(),
});
const conversationFields = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  providerId: z.number().int().positive().nullable().optional(),
  model: z.string().trim().min(1).max(200).nullable().optional(),
  settings: settings.optional(),
});
const messageBody = z.object({ content: z.string().trim().min(1, 'Повідомлення порожнє').max(100_000) });
const decisionsBody = z.object({ decisions: z.array(z.object({ id: z.string().min(1), approve: z.boolean() })).min(1).max(50) });
const searchQuery = z.object({ q: z.string().trim().max(200).optional() });

export const conversationRoutes = new Hono<AuthEnv>()
  .use(requireAuth)

  // --- Діалоги ---
  .get('/', query(searchQuery), async (c) => c.json(await conversations.list(c.var.user.id, c.req.valid('query').q)))
  .post('/', json(conversationFields), async (c) => c.json(await conversations.create(c.var.user.id, c.req.valid('json')), 201))
  .get('/:id', idParam, async (c) => c.json(await conversations.getWithMessages(c.var.user.id, c.req.valid('param').id)))
  .patch('/:id', idParam, json(conversationFields), async (c) =>
    c.json(await conversations.update(c.var.user.id, c.req.valid('param').id, c.req.valid('json'))),
  )
  .delete('/:id', idParam, async (c) => {
    await conversations.remove(c.var.user.id, c.req.valid('param').id);
    return c.body(null, 204);
  })

  // --- Повідомлення і генерація (SSE) ---
  .post('/:id/messages', idParam, json(messageBody), async (c) =>
    streamGeneration(c, await chat.sendMessage(c.var.user.id, c.req.valid('param').id, c.req.valid('json').content)),
  )
  .post('/:id/regenerate', idParam, async (c) => streamGeneration(c, await chat.regenerate(c.var.user.id, c.req.valid('param').id)))
  .patch('/:id/messages/:messageId', params(z.object({ id: entityId, messageId: entityId })), json(messageBody), async (c) => {
    const { id, messageId } = c.req.valid('param');
    return streamGeneration(c, await chat.editMessage(c.var.user.id, id, messageId, c.req.valid('json').content));
  })
  .post('/:id/tool-calls', idParam, json(decisionsBody), async (c) =>
    streamGeneration(c, await chat.resolveToolCalls(c.var.user.id, c.req.valid('param').id, c.req.valid('json').decisions)),
  )
  .post('/:id/stop', idParam, async (c) => {
    await chat.stop(c.var.user.id, c.req.valid('param').id);
    return c.body(null, 204);
  });
