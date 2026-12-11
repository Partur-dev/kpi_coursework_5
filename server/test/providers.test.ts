// Інтеграційний тест провайдерів і списку моделей (pnpm test).
// Замість реальних OpenAI/Anthropic піднімається локальний фейковий /v1/models.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { eq } from 'drizzle-orm';
import { app } from '../src/app.ts';
import { db } from '../src/db/index.ts';
import { providers, users } from '../src/db/schema.ts';

const KEY = 'sk-test-1234';
const fake = createServer((req, res) => {
  const anthropic = 'anthropic-version' in req.headers;
  const key = req.headers['x-api-key'] ?? req.headers.authorization?.replace('Bearer ', '');
  res.setHeader('content-type', 'application/json');
  if (key !== KEY) return res.writeHead(401).end(JSON.stringify({ error: { message: 'bad key' } }));
  if (!req.url?.startsWith('/v1/models')) return res.writeHead(404).end('{}');
  const body = anthropic
    ? { data: [{ id: 'claude-x', display_name: 'Claude X', type: 'model', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: 'claude-x', last_id: 'claude-x' }
    : { object: 'list', data: ['gpt-b', 'text-embedding-3-small', 'gpt-a'].map((id) => ({ id, object: 'model', created: 0, owned_by: 'x' })) };
  res.end(JSON.stringify(body));
});
let base = '';

const email = `providers-${Date.now()}@example.com`;
let cookie = '';
const call = (method: string, path: string, body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

before(async () => {
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  await call('POST', '/auth/register', { email, password: 'Str0ng!pass', acceptTerms: true });
  const login = await call('POST', '/auth/login', { email, password: 'Str0ng!pass' });
  cookie = login.headers.get('set-cookie')!.split(';')[0];
});

after(async () => {
  await db.delete(users).where(eq(users.email, email));
  await db.$client.end();
  fake.close();
});

test('CRUD провайдерів і список моделей', async () => {
  assert.equal((await app.request('/api/providers')).status, 401, 'без сесії');
  assert.equal((await call('POST', '/providers', { name: 'X', type: 'openai', baseUrl: 'ftp://x', apiKey: KEY })).status, 400);

  const created = await call('POST', '/providers', { name: 'OpenAI', type: 'openai', baseUrl: `${base}/v1/`, apiKey: KEY });
  assert.equal(created.status, 201);
  const openai = await created.json();
  assert.equal(openai.apiKeyHint, '••••1234');
  assert.equal(openai.baseUrl, `${base}/v1`, 'кінцевий слеш прибрано');
  assert.ok(!('apiKey' in openai), 'ключ не повертається клієнту');

  const [row] = await db.select().from(providers).where(eq(providers.id, openai.id));
  assert.ok(row.apiKey.startsWith('v1.') && !row.apiKey.includes(KEY), 'ключ у БД зашифровано');

  const anthropic = await (await call('POST', '/providers', { name: 'Anthropic', type: 'anthropic', baseUrl: base, apiKey: KEY })).json();
  const badKey = await (await call('POST', '/providers', { name: 'Bad', type: 'openai', baseUrl: `${base}/v1`, apiKey: 'wrong' })).json();
  const down = await (await call('POST', '/providers', { name: 'Down', type: 'openai', baseUrl: 'http://127.0.0.1:1/v1', apiKey: KEY })).json();
  const official = await (await call('POST', '/providers', { name: 'Official', type: 'anthropic', apiKey: KEY })).json();
  assert.equal(official.baseUrl, 'https://api.anthropic.com', 'адреса за замовчуванням');
  await call('DELETE', `/providers/${official.id}`);

  const models = await (await call('GET', '/models')).json();
  const byId = Object.fromEntries(models.map((m: { providerId: number }) => [m.providerId, m]));
  assert.deepEqual(byId[openai.id].models.map((m: { id: string }) => m.id), ['gpt-a', 'gpt-b'], 'без embedding, відсортовано');
  assert.deepEqual(byId[anthropic.id].models, [{ id: 'claude-x', name: 'Claude X' }]);
  assert.equal(byId[badKey.id].error, 'Невірний API-ключ або немає доступу');
  assert.equal(byId[down.id].error, 'Провайдер недоступний (мережа або таймаут)');
  assert.equal(byId[openai.id].error, null);

  // виправили ключ → кеш інвалідовано, модельки підтягнулись
  const fixed = await call('PATCH', `/providers/${badKey.id}`, { apiKey: KEY });
  assert.equal(fixed.status, 200);
  const after = await (await call('GET', '/models')).json();
  assert.equal(after.find((m: { providerId: number }) => m.providerId === badKey.id).models.length, 2);

  assert.equal((await call('PATCH', '/providers/999999999', { name: 'x' })).status, 404, 'чужий/неіснуючий');
  assert.equal((await call('PATCH', `/providers/${openai.id}`, { baseUrl: 'https://evil.example/v1' })).status, 400, 'нова адреса без ключа');
  // список доступних моделей провайдера (UC-08): фільтр і ручний список для недоступного /models
  await call('PATCH', `/providers/${openai.id}`, { models: ['gpt-b'] });
  await call('PATCH', `/providers/${down.id}`, { models: ['manual-model'] });
  const filtered = Object.fromEntries((await (await call('GET', '/models')).json()).map((m: { providerId: number }) => [m.providerId, m]));
  assert.deepEqual(filtered[openai.id].models.map((m: { id: string }) => m.id), ['gpt-b']);
  assert.deepEqual(filtered[down.id].models, [{ id: 'manual-model', name: 'manual-model' }]);
  assert.ok(filtered[down.id].error, 'помилка /models лишається видимою');

  assert.equal((await call('DELETE', `/providers/${down.id}`)).status, 204);
  assert.equal((await (await call('GET', '/providers')).json()).length, 3);
});
