// Інтеграційний тест модуля адміністрування (pnpm test).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, before, test } from 'node:test';
import { eq, inArray, like } from 'drizzle-orm';
import { app } from '../src/app.ts';
import { db } from '../src/db/index.ts';
import { generationErrors, users } from '../src/db/schema.ts';

const tag = `adm${Date.now()}`;
const emails = { admin: `${tag}-admin@example.com`, alice: `${tag}-alice@example.com`, bob: `${tag}-bob@example.com` };
const PASSWORD = 'Str0ng!pass';
const cookies: Record<string, string> = {};

const req = (who: string | null, method: string, path: string, body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', cookie: who ? cookies[who] : '' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const login = async (who: keyof typeof emails) => {
  const res = await req(null, 'POST', '/auth/login', { email: emails[who], password: PASSWORD });
  if (res.ok) cookies[who] = res.headers.get('set-cookie')!.split(';')[0];
  return res.status;
};

before(async () => {
  for (const email of Object.values(emails)) await req(null, 'POST', '/auth/register', { email, password: PASSWORD, acceptTerms: true });
  // перший адміністратор призначається скриптом на сервері, не через API
  const out = execFileSync('node', ['--env-file=.env', 'scripts/make-admin.ts', emails.admin.toUpperCase()], { encoding: 'utf8' });
  assert.match(out, /тепер адміністратор/);
  for (const who of ['admin', 'alice', 'bob'] as const) await login(who);
});

after(async () => {
  await db.delete(generationErrors).where(like(generationErrors.providerName, `${tag}%`));
  await db.delete(users).where(inArray(users.email, Object.values(emails)));
  await db.$client.end();
});

test('доступ лише для адміністратора (NFR-12)', async () => {
  assert.equal((await req(null, 'GET', '/admin/users')).status, 401);
  assert.equal((await req('alice', 'GET', '/admin/users')).status, 403);
  assert.equal((await req('alice', 'GET', '/admin/errors')).status, 403);
  assert.equal((await req('admin', 'GET', '/admin/users')).status, 200);
});

test('список, блокування, видалення користувачів', async () => {
  await req('alice', 'POST', '/conversations', {});
  const list = await (await req('admin', 'GET', `/admin/users?q=${tag}`)).json();
  assert.deepEqual(list.map((u: any) => u.email).sort(), Object.values(emails).sort());
  const alice = list.find((u: any) => u.email === emails.alice);
  const admin = list.find((u: any) => u.email === emails.admin);
  assert.equal(alice.conversations, 1);
  assert.ok(alice.lastActivity);
  assert.ok(!('passwordHash' in alice));

  // блокування: сесії скинуто одразу, вхід заборонено; розблокування повертає доступ
  assert.equal((await req('admin', 'PATCH', `/admin/users/${alice.id}`, { isBlocked: true })).status, 200);
  assert.equal((await req('alice', 'GET', '/auth/me')).status, 401, 'сесію завершено');
  assert.equal(await login('alice'), 403);
  await req('admin', 'PATCH', `/admin/users/${alice.id}`, { isBlocked: false });
  assert.equal(await login('alice'), 200);

  // над адміністраторами (і собою) дії заборонені
  assert.equal((await req('admin', 'PATCH', `/admin/users/${admin.id}`, { isBlocked: true })).status, 403);
  assert.equal((await req('admin', 'DELETE', `/admin/users/${admin.id}`)).status, 403);
  assert.equal((await req('admin', 'DELETE', '/admin/users/999999999')).status, 404);

  // видалення: акаунт зникає, записи журналу лишаються знеособленими
  await db.insert(generationErrors).values({ userId: alice.id, providerName: `${tag}-gone`, providerType: 'openai', errorType: 'timeout', message: 't' });
  assert.equal((await req('admin', 'DELETE', `/admin/users/${alice.id}`)).status, 204);
  assert.equal(await login('alice'), 401);
  const { items } = await (await req('admin', 'GET', `/admin/errors?provider=${tag}-gone`)).json();
  assert.deepEqual([items[0].userId, items[0].userEmail], [null, null]);
});

test('журнал помилок: фільтри і пагінація (FR-34)', async () => {
  const [bob] = await db.select({ id: users.id }).from(users).where(eq(users.email, emails.bob));
  const row = (providerName: string, errorType: 'auth' | 'rate_limit' | 'safety_block', createdAt: string) => ({
    userId: bob.id, providerName: `${tag}-log-${providerName}`, providerType: 'openai' as const, model: 'm', errorType, message: errorType, createdAt: new Date(createdAt),
  });
  await db.insert(generationErrors).values([
    row('OpenRouter', 'rate_limit', '2026-11-01T10:00:00Z'),
    row('OpenRouter', 'rate_limit', '2026-11-15T10:00:00Z'),
    row('OpenRouter', 'safety_block', '2026-11-20T10:00:00Z'),
    row('Anthropic', 'auth', '2026-12-01T10:00:00Z'),
  ]);
  const get = async (qs: string) => (await req('admin', 'GET', `/admin/errors?provider=${tag}-log&${qs}`)).json();

  let r = await get('');
  assert.equal(r.total, 4);
  assert.equal(r.items[0].providerName, `${tag}-log-Anthropic`, 'новіші першими');
  assert.equal(r.items[0].userEmail, emails.bob);
  assert.equal((await get('type=rate_limit')).total, 2);
  assert.equal((await (await req('admin', 'GET', `/admin/errors?provider=${tag}-LOG-openrouter`)).json()).total, 3, 'без урахування регістру');
  assert.equal((await get('from=2026-11-10&to=2026-11-30')).total, 2);
  r = await get('limit=3&offset=3');
  assert.deepEqual([r.total, r.items.length], [4, 1]);
  assert.equal((await req('admin', 'GET', '/admin/errors?type=nope')).status, 400);
});
