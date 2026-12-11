// Інтеграційний тест діалогів і потокової генерації (pnpm test).
// Фейковий провайдер стрімить у форматах OpenAI Chat Completions та Anthropic Messages.
import assert from 'node:assert/strict';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { and, eq } from 'drizzle-orm';
import { app } from '../src/app.ts';
import { db } from '../src/db/index.ts';
import { generationErrors, messages, users } from '../src/db/schema.ts';

const KEY = 'sk-test-1234';
const lastBody: Record<string, any> = {};

const sse = (res: ServerResponse, events: [string | null, unknown][]) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const [event, data] of events) res.write(`${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(data)}\n\n`);
};
const oaChunk = (delta: object, finish: string | null = null) => [
  null,
  { id: 'c', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] },
] as [null, unknown];

const fake = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};

  if (req.url?.startsWith('/v1/models')) {
    res.setHeader('content-type', 'application/json');
    const thinking = { supported: true, types: { adaptive: { supported: true }, enabled: { supported: true }, disabled: { supported: true }, between_tools: { supported: false } } };
    return res.end(JSON.stringify({ data: [{ id: 'claude-x', display_name: 'Claude X', type: 'model', created_at: '2026-01-01T00:00:00Z', capabilities: { thinking } }], has_more: false, first_id: null, last_id: null }));
  }

  if (req.url === '/v1/chat/completions') {
    lastBody.openai = body;
    if (body.model === 'fail') return res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":{"message":"boom"}}');
    if (body.model === 'slow') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const timer = setInterval(() => res.write(`data: ${JSON.stringify(oaChunk({ content: 'tick ' })[1])}\n\n`), 20);
      return req.socket.on('close', () => clearInterval(timer));
    }
    if (body.model === 'filtered') {
      sse(res, [oaChunk({ content: 'part' }), oaChunk({}, 'content_filter')]);
      return res.end('data: [DONE]\n\n');
    }
    sse(res, [oaChunk({ reasoning_content: 'hmm' }), oaChunk({ content: 'Hel' }), oaChunk({ content: 'lo' }), oaChunk({}, 'stop')]);
    return res.end('data: [DONE]\n\n');
  }

  if (req.url === '/v1/messages') {
    lastBody.anthropic = body;
    sse(res, [
      ['message_start', { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', content: [], model: body.model, stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } }],
      ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }],
      ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'думаю' } }],
      ['content_block_stop', { type: 'content_block_stop', index: 0 }],
      ['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }],
      ['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Відповідь' } }],
      ['content_block_stop', { type: 'content_block_stop', index: 1 }],
      ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 2 } }],
      ['message_stop', { type: 'message_stop' }],
    ]);
    return res.end();
  }
  res.writeHead(404).end();
});

const email = `chat-${Date.now()}@example.com`;
let cookie = '';
let base = '';
const call = (method: string, path: string, body?: unknown) =>
  app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });

type Event = { event: string; data: any };
const parseSSE = (text: string): Event[] =>
  text
    .split('\n\n')
    .filter((b) => b.trim())
    .map((b) => ({ event: /^event: (.*)$/m.exec(b)![1], data: JSON.parse(/^data: (.*)$/m.exec(b)![1]) }));
const run = async (method: string, path: string, body?: unknown) => {
  const res = await call(method, path, body);
  assert.equal(res.headers.get('content-type'), 'text/event-stream', `${path}: ${res.status}`);
  return parseSSE(await res.text());
};
const textOf = (events: Event[], type: string) => events.filter((e) => e.event === type).map((e) => e.data.delta).join('');
const doneOf = (events: Event[]) => events.at(-1)!;
const getConv = async (id: number) => (await call('GET', `/conversations/${id}`)).json();

before(async () => {
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  await call('POST', '/auth/register', { email, password: 'Str0ng!pass', acceptTerms: true });
  cookie = (await call('POST', '/auth/login', { email, password: 'Str0ng!pass' })).headers.get('set-cookie')!.split(';')[0];
});

after(async () => {
  // журнал помилок навмисно переживає видалення користувача — прибираємо тестові записи явно
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  await db.delete(generationErrors).where(eq(generationErrors.userId, u.id));
  await db.delete(users).where(eq(users.email, email));
  await db.$client.end();
  fake.close();
});

test('діалог з OpenAI-сумісним провайдером: стрімінг, пошук, регенерація, редагування', async () => {
  const provider = await (await call('POST', '/providers', { name: 'OA', type: 'openai', baseUrl: `${base}/v1`, apiKey: KEY })).json();
  const conv = await (await call('POST', '/conversations', {})).json();
  assert.equal((await call('POST', `/conversations/${conv.id}/messages`, { content: 'Привіт' })).status, 400, 'без моделі');

  await call('PATCH', `/conversations/${conv.id}`, { providerId: provider.id, model: 'gpt-a', settings: { temperature: 0.5, systemPrompt: 'S' } });
  const events = await run('POST', `/conversations/${conv.id}/messages`, { content: 'Привіт' });
  assert.equal(events[0].event, 'start');
  assert.equal(textOf(events, 'reasoning'), 'hmm');
  assert.equal(textOf(events, 'text'), 'Hello');
  assert.deepEqual(doneOf(events).data, { status: 'complete', error: null });
  assert.deepEqual(lastBody.openai.messages, [{ role: 'system', content: 'S' }, { role: 'user', content: 'Привіт' }]);
  assert.equal(lastBody.openai.temperature, 0.5);
  assert.equal(lastBody.openai.max_tokens, undefined, 'не заданий параметр не надсилається');

  let saved = await getConv(conv.id);
  assert.equal(saved.title, 'Привіт');
  assert.deepEqual(saved.messages.map((m: any) => [m.role, m.content, m.reasoning, m.status]), [
    ['user', 'Привіт', null, 'complete'],
    ['assistant', 'Hello', 'hmm', 'complete'],
  ]);

  assert.ok((await (await call('GET', '/conversations?q=hel')).json()).some((c: any) => c.id === conv.id), 'пошук за текстом відповіді');
  assert.deepEqual(await (await call('GET', '/conversations?q=%25')).json(), [], '% екранується');

  const oldAssistant = saved.messages[1].id;
  await run('POST', `/conversations/${conv.id}/regenerate`);
  saved = await getConv(conv.id);
  assert.equal(saved.messages.length, 2);
  assert.notEqual(saved.messages[1].id, oldAssistant, 'відповідь замінено');

  await run('PATCH', `/conversations/${conv.id}/messages/${saved.messages[0].id}`, { content: 'Змінено' });
  saved = await getConv(conv.id);
  assert.deepEqual(saved.messages.map((m: any) => m.content), ['Змінено', 'Hello']);
  assert.equal(lastBody.openai.messages.at(-1).content, 'Змінено');

  // помилка провайдера: часткова відповідь збережена, помилка в журналі (NFR-05, FR-34)
  await call('PATCH', `/conversations/${conv.id}`, { model: 'fail' });
  const failed = await run('POST', `/conversations/${conv.id}/messages`, { content: 'ще' });
  assert.equal(doneOf(failed).data.status, 'error');
  assert.match(doneOf(failed).data.error, /500/);
  assert.doesNotMatch(doneOf(failed).data.error, /boom/, 'текст відповіді провайдера не йде користувачу');

  await call('PATCH', `/conversations/${conv.id}`, { model: 'filtered' });
  const filtered = await run('POST', `/conversations/${conv.id}/messages`, { content: 'ще раз' });
  assert.equal(doneOf(filtered).data.status, 'error');
  saved = await getConv(conv.id);
  assert.deepEqual([saved.messages.at(-1).content, saved.messages.at(-1).status], ['part', 'error']);

  const log = await db.select().from(generationErrors).where(eq(generationErrors.conversationId, conv.id));
  assert.deepEqual(log.map((e) => e.errorType).sort(), ['provider_error', 'safety_block']);
  assert.match(log.find((e) => e.errorType === 'provider_error')!.message, /boom/, 'а в журнал адміна — йде');
});

test('зупинка генерації зберігає частину відповіді', async () => {
  const provider = await (await call('POST', '/providers', { name: 'Slow', type: 'openai', baseUrl: `${base}/v1`, apiKey: KEY })).json();
  const conv = await (await call('POST', '/conversations', { providerId: provider.id, model: 'slow' })).json();

  const res = await call('POST', `/conversations/${conv.id}/messages`, { content: 'довго' });
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  while (!text.includes('event: text')) text += (await reader.read()).value;

  assert.equal((await call('POST', `/conversations/${conv.id}/messages`, { content: 'паралельно' })).status, 409);
  assert.equal((await call('POST', `/conversations/${conv.id}/stop`)).status, 204);
  for (let r = await reader.read(); !r.done; r = await reader.read()) text += r.value;
  assert.equal(doneOf(parseSSE(text)).data.status, 'stopped');

  const [assistant] = await db.select().from(messages).where(and(eq(messages.conversationId, conv.id), eq(messages.role, 'assistant')));
  assert.equal(assistant.status, 'stopped');
  assert.match(assistant.content, /^tick/);
  assert.equal((await call('POST', `/conversations/${conv.id}/stop`)).status, 409, 'вже нічого зупиняти');
});

test('Anthropic: міркування в adaptive-режимі, без temperature', async () => {
  const provider = await (await call('POST', '/providers', { name: 'A', type: 'anthropic', baseUrl: base, apiKey: KEY })).json();
  const conv = await (
    await call('POST', '/conversations', { providerId: provider.id, model: 'claude-x', settings: { thinking: true, temperature: 0.3, systemPrompt: 'S' } })
  ).json();

  const events = await run('POST', `/conversations/${conv.id}/messages`, { content: 'Питання' });
  assert.equal(textOf(events, 'reasoning'), 'думаю');
  assert.equal(textOf(events, 'text'), 'Відповідь');
  assert.deepEqual(lastBody.anthropic.thinking, { type: 'adaptive', display: 'summarized' });
  assert.equal(lastBody.anthropic.temperature, undefined);
  assert.equal(lastBody.anthropic.system, 'S');
  assert.equal(lastBody.anthropic.max_tokens, 8192);

  const saved = await getConv(conv.id);
  assert.deepEqual([saved.messages[1].content, saved.messages[1].reasoning], ['Відповідь', 'думаю']);
  assert.equal((await call('DELETE', `/conversations/${conv.id}`)).status, 204);
  assert.equal((await call('GET', `/conversations/${conv.id}`)).status, 404);
});
