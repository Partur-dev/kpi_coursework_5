// Інтеграційний тест обліку користувачів на реальній БД (pnpm test).
// Створює тимчасового користувача і видаляє його наприкінці.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import { app } from '../src/app.ts';
import { config } from '../src/config.ts';
import { db } from '../src/db/index.ts';
import { users } from '../src/db/schema.ts';

const tag = `smoke-${Date.now()}`;
const email = `${tag}@example.com`;
const others = [`${tag}-lock@example.com`, `${tag}-old@example.com`, `${tag}-new@example.com`, `${tag}-taken@example.com`, `${tag}-race@example.com`, `${tag}-proxy@example.com`];
const password = 'Str0ng!pass';
const post = (path: string, body: unknown, cookie = '') =>
  app.request(`/api/auth${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });

after(async () => {
  await db.delete(users).where(inArray(users.email, [email, ...others]));
  await db.$client.end();
});

test('реєстрація, вхід, профіль, вихід, блокування', async () => {
  assert.equal((await post('/register', { email, password: 'short', acceptTerms: true })).status, 400);
  assert.equal((await post('/register', { email, password })).status, 400, 'без прийняття умов');
  assert.equal((await post('/register', { email, password, acceptTerms: true })).status, 201);
  assert.equal((await post('/register', { email: email.toUpperCase(), password, acceptTerms: true })).status, 409);

  assert.equal((await post('/login', { email, password: 'Wr0ng!pass' })).status, 401);
  const login = await post('/login', { email: ` ${email.toUpperCase()} `, password });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  assert.match(login.headers.get('set-cookie')!, /HttpOnly/);

  const me = await app.request('/api/auth/me', { headers: { cookie } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).email, email);

  const patch = await app.request('/api/auth/me', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name: 'Тест', currentPassword: 'Wr0ng!pass', newPassword: 'N3w!password' }),
  });
  assert.equal(patch.status, 400, 'невірний поточний пароль');

  // блокування діє одразу, навіть на вже відкриту сесію (FR-32)
  await db.update(users).set({ isBlocked: true }).where(eq(users.email, email));
  assert.equal((await app.request('/api/auth/me', { headers: { cookie } })).status, 403);
  assert.equal((await post('/login', { email, password })).status, 403);
  await db.update(users).set({ isBlocked: false }).where(eq(users.email, email));

  assert.equal((await post('/logout', {}, cookie)).status, 204);
  assert.equal((await app.request('/api/auth/me', { headers: { cookie } })).status, 401, 'токен інвалідовано');
  assert.equal((await app.request('/api/auth/me')).status, 401);
});

test('CSRF: форма з чужого Origin відхиляється', async () => {
  const res = await app.request('http://localhost/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' },
    body: 'email=a',
  });
  assert.equal(res.status, 403);
});

test('тимчасове блокування входу після 5 невдалих спроб (UC-02)', async () => {
  const lockEmail = others[0];
  await post('/register', { email: lockEmail, password, acceptTerms: true });
  for (let i = 0; i < 5; i++) assert.equal((await post('/login', { email: lockEmail, password: 'Wr0ng!pass' })).status, 401);
  const locked = await post('/login', { email: lockEmail, password });
  assert.equal(locked.status, 429, 'навіть правильний пароль не перевіряється під час блокування');
  assert.ok(Number(locked.headers.get('retry-after')) > 0);
  assert.equal((await post('/login', { email, password })).status, 200, 'інші акаунти не зачеплено');
});

test('зміна пошти в профілі (ТЗ 4.1.1)', async () => {
  const [oldEmail, newEmail, taken] = others.slice(1);
  await post('/register', { email: oldEmail, password, acceptTerms: true });
  await post('/register', { email: taken, password, acceptTerms: true });
  const login = async (e: string) => (await post('/login', { email: e, password })).headers.get('set-cookie')?.split(';')[0] ?? '';
  const cookie = await login(oldEmail);
  const second = await login(oldEmail);
  const patch = (body: unknown) =>
    app.request('/api/auth/me', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });

  assert.equal((await patch({ email: newEmail })).status, 400, 'без поточного пароля');
  assert.equal((await patch({ email: newEmail, currentPassword: 'Wr0ng!pass' })).status, 400);
  assert.equal((await patch({ email: taken, currentPassword: password })).status, 409);
  const ok = await patch({ email: newEmail.toUpperCase(), currentPassword: password });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).email, newEmail);
  assert.equal((await app.request('/api/auth/me', { headers: { cookie: second } })).status, 401, 'інші сесії завершено');
  assert.equal((await app.request('/api/auth/me', { headers: { cookie } })).status, 200, 'поточна лишилась');
  assert.ok(await login(newEmail));
});

test('паралельний перебір не обходить ліміт спроб', async () => {
  const raceEmail = others[4];
  await post('/register', { email: raceEmail, password, acceptTerms: true });
  const statuses: number[] = await Promise.all(Array.from({ length: 12 }, async () => (await post('/login', { email: raceEmail, password: 'Wr0ng!pass' })).status));
  assert.equal(statuses.filter((s) => s === 401).length, 5, 'пароль перевірено не більше 5 разів');
  assert.equal(statuses.filter((s) => s === 429).length, 7);
});

test('за проксі (TRUST_PROXY=1) ліміт рахується для IP клієнта з X-Forwarded-For', async () => {
  const proxyEmail = others[5];
  await post('/register', { email: proxyEmail, password, acceptTerms: true });
  const from = (ip: string, pw: string) =>
    app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': `1.1.1.1, ${ip}` },
      body: JSON.stringify({ email: proxyEmail, password: pw }),
    });
  Object.assign(config, { trustProxy: true }); // те саме, що TRUST_PROXY=1 у .env
  try {
    for (let i = 0; i < 5; i++) await from('10.0.0.1', 'Wr0ng!pass');
    assert.equal((await from('10.0.0.1', password)).status, 429, 'адресу зловмисника заблоковано');
    assert.equal((await from('10.0.0.2', password)).status, 200, 'власник з іншої адреси входить');
  } finally {
    Object.assign(config, { trustProxy: false });
  }
});
