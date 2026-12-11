// Інтеграційний тест MCP-серверів і викликів інструментів з підтвердженням (pnpm test).
// Фейковий MCP-сервер — на офіційному SDK; фейковий провайдер спершу просить виклик
// інструмента, а коли отримує результат — відповідає текстом.
import assert from 'node:assert/strict';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { serve } from '@hono/node-server';
import { McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { app } from '../src/app.ts';
import { db } from '../src/db/index.ts';
import { generationErrors, users } from '../src/db/schema.ts';

// --- Фейковий MCP-сервер (stateless: нова пара сервер+транспорт на кожен запит) ---
let mcpUrl = '';
const mcpHttp = serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: async (req) => {
    if (req.headers.get('authorization') !== 'Bearer t') return new Response('unauthorized', { status: 401 });
    const server = new McpServer({ name: 'fake', version: '1.0.0' });
    server.registerTool('add', { description: 'Додає два числа', inputSchema: z.object({ a: z.number(), b: z.number() }) }, async ({ a, b }) => ({
      content: [{ type: 'text', text: String(a + b) }],
    }));
    server.registerTool('boom', { description: 'Завжди падає' }, async () => {
      throw new Error('kaboom');
    });
    const transport = new WebStandardStreamableHTTPServerTransport();
    await server.connect(transport);
    return transport.handleRequest(req);
  },
});

// --- Фейковий провайдер ---
const KEY = 'sk-test-1234';
const bodies: Record<string, any[]> = { openai: [], anthropic: [] };
const sse = (res: ServerResponse, events: [string | null, unknown][]) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const [event, data] of events) res.write(`${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(data)}\n\n`);
  res.end();
};
const oa = (delta: object, finish: string | null = null): [null, unknown] => [
  null,
  { id: 'c', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] },
];
const an = (data: { type: string }): [string, unknown] => [data.type, data];

const provider = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw || '{}');

  if (req.url === '/v1/chat/completions') {
    bodies.openai.push(body);
    const last = body.messages.at(-1);
    if (last.role === 'tool') return sse(res, [oa({ content: `Результат: ${last.content}` }), oa({}, 'stop')]);
    const want = last.content.includes('boom') ? '__boom' : '__add';
    const name = body.tools?.find((t: any) => t.function.name.endsWith(want))?.function.name;
    if (!name) return sse(res, [oa({ content: 'інструментів немає' }), oa({}, 'stop')]);
    // аргументи навмисно розбиті на фрагменти, як у реальному стрімі
    return sse(res, [
      oa({ tool_calls: [{ index: 0, id: `call_${bodies.openai.length}`, type: 'function', function: { name, arguments: '' } }] }),
      oa({ tool_calls: [{ index: 0, function: { arguments: '{"a":2,' } }] }),
      oa({ tool_calls: [{ index: 0, function: { arguments: '"b":3}' } }] }),
      oa({}, 'tool_calls'),
    ]);
  }

  if (req.url === '/v1/messages') {
    bodies.anthropic.push(body);
    const last = body.messages.at(-1);
    const start = an({ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], model: body.model, stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } } as any);
    if (Array.isArray(last.content) && last.content[0]?.type === 'tool_result')
      return sse(res, [
        start,
        an({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } as any),
        an({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: `Готово: ${last.content[0].content}` } } as any),
        an({ type: 'content_block_stop', index: 0 } as any),
        an({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } } as any),
        an({ type: 'message_stop' }),
      ]);
    const name = body.tools.find((t: any) => t.name.endsWith('__add')).name;
    return sse(res, [
      start,
      an({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } } as any),
      an({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'треба порахувати' } } as any),
      an({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig-123' } } as any),
      an({ type: 'content_block_stop', index: 0 } as any),
      an({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name, input: {} } } as any),
      an({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"a":2' } } as any),
      an({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: ',"b":3}' } } as any),
      an({ type: 'content_block_stop', index: 1 } as any),
      an({ type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 1 } } as any),
      an({ type: 'message_stop' }),
    ]);
  }
  res.writeHead(404).end();
});

// --- Хелпери ---
const email = `mcp-${Date.now()}@example.com`;
let cookie = '';
let base = '';
const call = (method: string, path: string, body?: unknown) =>
  app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
type Event = { event: string; data: any };
const run = async (method: string, path: string, body?: unknown): Promise<Event[]> => {
  const res = await call(method, path, body);
  assert.equal(res.headers.get('content-type'), 'text/event-stream', `${path}: ${res.status} ${await res.clone().text()}`);
  return (await res.text())
    .split('\n\n')
    .filter((b) => b.trim())
    .map((b) => ({ event: /^event: (.*)$/m.exec(b)![1], data: JSON.parse(/^data: (.*)$/m.exec(b)![1]) }));
};
const find = (events: Event[], name: string) => events.find((e) => e.event === name)?.data;
const text = (events: Event[]) => events.filter((e) => e.event === 'text').map((e) => e.data.delta).join('');

before(async () => {
  await new Promise<void>((r) => provider.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  await new Promise<void>((r) => (mcpHttp.listening ? r() : mcpHttp.once('listening', r)));
  mcpUrl = `http://127.0.0.1:${(mcpHttp.address() as AddressInfo).port}/mcp`;
  await call('POST', '/auth/register', { email, password: 'Str0ng!pass', acceptTerms: true });
  cookie = (await call('POST', '/auth/login', { email, password: 'Str0ng!pass' })).headers.get('set-cookie')!.split(';')[0];
});

after(async () => {
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  await db.delete(generationErrors).where(eq(generationErrors.userId, u.id));
  await db.delete(users).where(eq(users.email, email));
  await db.$client.end();
  provider.close();
  mcpHttp.close();
});

let serverId = 0;

test('CRUD MCP-серверів: заголовки шифруються і не повертаються', async () => {
  const created = await call('POST', '/mcp-servers', { name: 'Calc', url: mcpUrl, headers: { Authorization: 'Bearer t' } });
  assert.equal(created.status, 201);
  const server = await created.json();
  serverId = server.id;
  assert.deepEqual(server.headerNames, ['Authorization']);
  assert.ok(!('headers' in server));

  const tools = await (await call('GET', `/mcp-servers/${serverId}/tools`)).json();
  assert.deepEqual(tools.map((t: any) => t.name).sort(), ['add', 'boom']);

  assert.equal((await call('PATCH', `/mcp-servers/${serverId}`, { url: 'https://evil.example/mcp' })).status, 400, 'нова адреса без заголовків');
  const bad = await (await call('POST', '/mcp-servers', { name: 'NoAuth', url: mcpUrl })).json();
  assert.equal((await call('GET', `/mcp-servers/${bad.id}/tools`)).status, 502);
  assert.equal((await call('DELETE', `/mcp-servers/${bad.id}`)).status, 204);
});

test('OpenAI-формат: виклик → підтвердження → результат → відповідь; відхилення; помилка інструмента', async () => {
  const p = await (await call('POST', '/providers', { name: 'OA', type: 'openai', baseUrl: `${base}/v1`, apiKey: KEY })).json();
  const conv = await (await call('POST', '/conversations', { providerId: p.id, model: 'tool-model' })).json();

  const first = await run('POST', `/conversations/${conv.id}/messages`, { content: 'Скільки 2+3?' });
  const [pending] = find(first, 'tool_calls').calls;
  assert.deepEqual({ ...pending, id: undefined }, { id: undefined, serverId, name: 'add', arguments: { a: 2, b: 3 }, status: 'pending' });
  assert.equal(find(first, 'done').status, 'complete');
  assert.equal(bodies.openai.at(-1).tools[0].function.name, `m${serverId}__add`);

  assert.equal((await call('POST', `/conversations/${conv.id}/messages`, { content: 'ще' })).status, 409, 'спершу рішення');
  assert.equal((await call('POST', `/conversations/${conv.id}/tool-calls`, { decisions: [{ id: 'other', approve: true }] })).status, 400);

  const second = await run('POST', `/conversations/${conv.id}/tool-calls`, { decisions: [{ id: pending.id, approve: true }] });
  assert.deepEqual(find(second, 'tool_result'), { id: pending.id, content: '5', isError: false, status: 'approved' });
  assert.equal(text(second), 'Результат: 5');
  const sent = bodies.openai.at(-1).messages;
  assert.deepEqual(sent.at(-2).tool_calls[0].function, { name: `m${serverId}__add`, arguments: '{"a":2,"b":3}' });
  assert.deepEqual(sent.at(-1), { role: 'tool', tool_call_id: pending.id, content: '5' });

  const saved = await (await call('GET', `/conversations/${conv.id}`)).json();
  assert.deepEqual(saved.messages.map((m: any) => m.role), ['user', 'assistant', 'tool', 'assistant']);
  assert.equal(saved.messages[1].toolCalls[0].status, 'approved');

  // відхилення: модель отримує відмову як результат
  const third = await run('POST', `/conversations/${conv.id}/messages`, { content: 'А 2+3 ще раз?' });
  const rejectId = find(third, 'tool_calls').calls[0].id;
  const fourth = await run('POST', `/conversations/${conv.id}/tool-calls`, { decisions: [{ id: rejectId, approve: false }] });
  assert.equal(find(fourth, 'tool_result').status, 'rejected');
  assert.match(text(fourth), /відхилив/);

  // помилка інструмента: результат isError, запис tool_error у журналі
  const fifth = await run('POST', `/conversations/${conv.id}/messages`, { content: 'boom' });
  const boomId = find(fifth, 'tool_calls').calls[0].id;
  const sixth = await run('POST', `/conversations/${conv.id}/tool-calls`, { decisions: [{ id: boomId, approve: true }] });
  assert.equal(find(sixth, 'tool_result').isError, true);
  const log = await db.select().from(generationErrors).where(eq(generationErrors.conversationId, conv.id));
  assert.deepEqual(log.map((e) => e.errorType), ['tool_error']);

  // інструменти вимкнено в налаштуваннях діалогу
  await call('PATCH', `/conversations/${conv.id}`, { settings: { tools: false } });
  await run('POST', `/conversations/${conv.id}/messages`, { content: 'без інструментів' });
  assert.equal(bodies.openai.at(-1).tools, undefined);
});

test('Anthropic-формат: thinking з підписом і tool_result повертаються моделі', async () => {
  const p = await (await call('POST', '/providers', { name: 'A', type: 'anthropic', baseUrl: base, apiKey: KEY })).json();
  const conv = await (await call('POST', '/conversations', { providerId: p.id, model: 'claude-x', settings: { thinking: true } })).json();

  const first = await run('POST', `/conversations/${conv.id}/messages`, { content: 'Скільки 2+3?' });
  const [pending] = find(first, 'tool_calls').calls;
  assert.deepEqual(pending.arguments, { a: 2, b: 3 });

  const second = await run('POST', `/conversations/${conv.id}/tool-calls`, { decisions: [{ id: pending.id, approve: true }] });
  assert.equal(text(second), 'Готово: 5');
  const [, assistantTurn, toolTurn] = bodies.anthropic.at(-1).messages;
  assert.deepEqual(assistantTurn.content[0], { type: 'thinking', thinking: 'треба порахувати', signature: 'sig-123' });
  assert.equal(assistantTurn.content[1].type, 'tool_use');
  assert.deepEqual(toolTurn, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '5' }] });
});
