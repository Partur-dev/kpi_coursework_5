// Тест RAG (pnpm test): чанкер + повний шлях завантаження → векторизація → пошук → контекст моделі.
// Використовує справжню локальну модель ембеддингів (перший запуск качає ~130 МБ у server/models).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { eq } from 'drizzle-orm';
import { app } from '../src/app.ts';
import { db } from '../src/db/index.ts';
import { chunks, files, users } from '../src/db/schema.ts';
import { removeUserDir as removeUserUploads } from '../src/services/rag/storage.ts';
import { chunkText, normalize } from '../src/services/rag/text.ts';

test('chunkText: межі, перекриття, нічого не губиться', () => {
  const para = (n: number) => `Абзац ${n}. ` + 'слово '.repeat(60).trim() + '.';
  const text = Array.from({ length: 12 }, (_, i) => para(i)).join('\n\n');
  const parts = chunkText(text, 1000, 200);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p.length <= 1200), 'розмір ≤ size + overlap');
  for (let i = 0; i < 12; i++) assert.ok(parts.some((p) => p.includes(`Абзац ${i}.`)), `абзац ${i} на місці`);
  assert.ok(parts[1].startsWith('слово'), 'наступний чанк починається з перекриття');

  // одне «слово» без пробілів довше за size — жорсткий поділ, жоден символ не губиться
  const long = 'abcdefghij'.repeat(250);
  const hard = chunkText(long, 1000, 200);
  assert.equal(hard[0], long.slice(0, 1000));
  assert.ok(hard.every((p) => p.length <= 1000 + 200 + 1));
  assert.ok(hard.at(-1)!.endsWith(long.slice(-500)));
  assert.deepEqual(chunkText('   \n\n  '), []);
  assert.equal(normalize('a\r\n\r\n\r\n\r\nb  \t c\0'), 'a\n\nb c');
});

// --- Фейковий провайдер: запам'ятовує системний промпт ---
let lastSystem = '';
const provider = createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  lastSystem = JSON.parse(raw).messages.find((m: any) => m.role === 'system')?.content ?? '';
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] })}\n\n`);
  res.end('data: [DONE]\n\n');
});

// Мінімальний PDF з одним рядком тексту (pdf.js сам відновлює таблицю xref)
const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 52>>stream
BT /F1 12 Tf 10 50 Td (PostgreSQL stores vectors) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`;

const TXT = [
  'Київ — столиця України, розташований на річці Дніпро. Населення міста близько трьох мільйонів.',
  'Борщ готують з буряка, капусти, картоплі та моркви. Подають зі сметаною і пампушками.',
  'Сонячна система складається з Сонця та восьми планет, найбільша з яких — Юпітер.',
].join('\n\n');

const email = `rag-${Date.now()}@example.com`;
let cookie = '';
let base = '';
const call = (method: string, path: string, body?: unknown) =>
  app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
const upload = (convId: number, list: File[]) => {
  const form = new FormData();
  for (const f of list) form.append('files', f);
  // браузер завжди надсилає Origin; без нього CSRF-захист відхиляє multipart-запит
  return app.request(`http://localhost/api/conversations/${convId}/files`, { method: 'POST', headers: { cookie, origin: 'http://localhost' }, body: form });
};

before(async () => {
  await new Promise<void>((r) => provider.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  await call('POST', '/auth/register', { email, password: 'Str0ng!pass', acceptTerms: true });
  cookie = (await call('POST', '/auth/login', { email, password: 'Str0ng!pass' })).headers.get('set-cookie')!.split(';')[0];
});

after(async () => {
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  await db.delete(users).where(eq(users.id, u.id));
  await removeUserUploads(u.id);
  await db.$client.end();
  provider.close();
});

test('завантаження → векторизація → контекст для моделі → видалення', { timeout: 180_000 }, async () => {
  const p = await (await call('POST', '/providers', { name: 'OA', type: 'openai', baseUrl: `${base}/v1`, apiKey: 'sk-test' })).json();
  const conv = await (await call('POST', '/conversations', { providerId: p.id, model: 'm', settings: { systemPrompt: 'Будь ввічливим.' } })).json();

  // валідація формату й розміру (FR-27)
  assert.equal((await upload(conv.id, [new File(['MZ'], 'virus.exe')])).status, 400);
  assert.equal((await upload(conv.id, [new File(['not a pdf'], 'fake.pdf')])).status, 400, 'вміст не PDF');
  assert.equal((await upload(conv.id, [new File([new Uint8Array([0, 1, 2])], 'bin.txt')])).status, 400, 'бінарний «текст»');
  assert.equal((await upload(conv.id, [new File([''], 'empty.txt')])).status, 400);

  const res = await upload(conv.id, [new File([TXT], 'знання.txt'), new File([PDF], 'db.pdf')]);
  assert.equal(res.status, 202);
  const created = await res.json();
  assert.deepEqual(created.map((f: any) => f.status), ['processing', 'processing']);

  // фонова індексація: чекаємо ready
  let list: any[] = created;
  for (let i = 0; i < 600 && list.some((f) => f.status === 'processing'); i++) {
    await new Promise((r) => setTimeout(r, 200));
    list = await (await call('GET', `/conversations/${conv.id}/files`)).json();
  }
  assert.deepEqual(list.map((f) => [f.name, f.status, f.error]), [['знання.txt', 'ready', null], ['db.pdf', 'ready', null]]);
  const pdfChunks = await db.select().from(chunks).where(eq(chunks.fileId, created[1].id));
  assert.match(pdfChunks[0].content, /PostgreSQL stores vectors/);

  // пошук: релевантний фрагмент — першим у системному промпті, після промпту користувача
  const sse = await (await call('POST', `/conversations/${conv.id}/messages`, { content: 'Яка столиця України?' })).text();
  const sources = JSON.parse(/event: sources\ndata: (.*)/.exec(sse)![1]).sources;
  assert.equal(sources[0].fileName, 'знання.txt');
  assert.ok(lastSystem.startsWith('Будь ввічливим.'));
  const firstDoc = /<document name="([^"]+)" fragment="\d+">\n([\s\S]*?)\n<\/document>/.exec(lastSystem)!;
  assert.equal(firstDoc[1], 'знання.txt');
  assert.match(firstDoc[2], /Київ/);

  // ліміт обсягу тексту: файл у межах 10 МБ, але тексту більше, ніж встигнемо векторизувати
  let [big] = await (await upload(conv.id, [new File(['слово '.repeat(200_000)], 'big.txt')])).json();
  while (big.status === 'processing') {
    await new Promise((r) => setTimeout(r, 100));
    big = (await (await call('GET', `/conversations/${conv.id}/files`)).json()).find((f: any) => f.id === big.id);
  }
  assert.deepEqual([big.status, big.error], ['error', 'Забагато тексту у файлі (понад 1 млн символів)']);
  assert.equal((await db.select().from(chunks).where(eq(chunks.fileId, big.id))).length, 0);

  // видалення файлу прибирає вектори і файл з диска (FR-29)
  const [stored] = await db.select().from(files).where(eq(files.id, created[0].id));
  assert.ok(existsSync(stored.storagePath));
  assert.equal((await call('DELETE', `/conversations/${conv.id}/files/${created[0].id}`)).status, 204);
  assert.equal((await db.select().from(chunks).where(eq(chunks.fileId, created[0].id))).length, 0);
  assert.ok(!existsSync(stored.storagePath));

  // видалення діалогу прибирає решту файлів з диска
  const [pdfRow] = await db.select().from(files).where(eq(files.id, created[1].id));
  assert.equal((await call('DELETE', `/conversations/${conv.id}`)).status, 204);
  assert.ok(!existsSync(pdfRow.storagePath));
});
