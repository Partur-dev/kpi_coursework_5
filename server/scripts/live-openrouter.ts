// Ручна перевірка на живому OpenRouter (pnpm live): звичайна відповідь, виклик MCP-інструмента
// з підтвердженням, зупинка генерації і RAG по технічному завданню (../РГР_ТЗ.docx). Ключ — TEST_OPENROUTER_API_KEY у ../.env (не в git).
// Модель: MODEL=... pnpm live (за замовчуванням безкоштовна Gemma 4). Тимчасовий користувач видаляється.
import { serve } from '@hono/node-server';
import { McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { eq } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { app } from '../src/app.ts';
import { db } from '../src/db/index.ts';
import { generationErrors, messages, users } from '../src/db/schema.ts';
import { removeUserDir as removeUserUploads } from '../src/services/rag/storage.ts';

const MODEL = process.env.MODEL ?? 'google/gemma-4-31b-it:free';
const mcp = serve({ port: 0, hostname: '127.0.0.1', fetch: async (req) => {
  const s = new McpServer({ name: 'calc', version: '1.0.0' });
  s.registerTool('add', { description: 'Adds two integers and returns the sum', inputSchema: z.object({ a: z.number(), b: z.number() }) }, async ({ a, b }) => ({ content: [{ type: 'text', text: String(a + b) }] }));
  const t = new WebStandardStreamableHTTPServerTransport(); await s.connect(t); return t.handleRequest(req);
} });
await new Promise((r) => mcp.once('listening', r));

const email = `live-${Date.now()}@example.com`;
let cookie = '';
const call = (method: string, path: string, body?: unknown) => app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
const run = async (method: string, path: string, body?: unknown) => {
  const t0 = Date.now(); const res = await call(method, path, body);
  if (res.headers.get('content-type') !== 'text/event-stream') return console.log('HTTP', res.status, await res.text()), [];
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let raw = '', firstText = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) { raw += r.value; if (!firstText && raw.includes('event: text')) firstText = Date.now() - t0; }
  const ev = raw.split('\n\n').filter(Boolean).map((b) => ({ event: /^event: (.*)$/m.exec(b)![1], data: JSON.parse(/^data: (.*)$/m.exec(b)![1]) }));
  const join = (n: string) => ev.filter((e) => e.event === n).map((e) => e.data.delta).join('');
  console.log(`  total ${Date.now() - t0}ms, first text token ${firstText}ms, text chunks ${ev.filter((e) => e.event === 'text').length}, reasoning chunks ${ev.filter((e) => e.event === 'reasoning').length}`);
  for (const e of ev.filter((e) => !['text', 'reasoning', 'start'].includes(e.event))) console.log('  ', e.event, JSON.stringify(e.data));
  if (join('reasoning')) console.log('  reasoning:', join('reasoning').replace(/\s+/g, ' ').slice(0, 200));
  console.log('  text:', join('text').replace(/\s+/g, ' ').slice(0, 300));
  return ev;
};

try {
  await call('POST', '/auth/register', { email, password: 'Str0ng!pass', acceptTerms: true });
  cookie = (await call('POST', '/auth/login', { email, password: 'Str0ng!pass' })).headers.get('set-cookie')!.split(';')[0];
  const p = await (await call('POST', '/providers', { name: 'OpenRouter', type: 'openai', baseUrl: 'https://openrouter.ai/api/v1', apiKey: process.env.TEST_OPENROUTER_API_KEY })).json();
  const conv = await (await call('POST', '/conversations', { providerId: p.id, model: MODEL, settings: { temperature: 0.3, systemPrompt: 'Відповідай українською, коротко.' } })).json();
  console.log(`model: ${MODEL}\n\n1) plain chat`);
  await run('POST', `/conversations/${conv.id}/messages`, { content: 'Привіт! Одним реченням: що таке Model Context Protocol?' });

  await call('POST', '/mcp-servers', { name: 'Calc', url: `http://127.0.0.1:${(mcp.address() as AddressInfo).port}/mcp` });
  console.log('\n2) tool call');
  const ev = await run('POST', `/conversations/${conv.id}/messages`, { content: 'Скільки буде 1234 + 4321? Обовʼязково використай інструмент.' });
  const calls = ev.find((e) => e.event === 'tool_calls')?.data.calls ?? [];
  if (calls.length) {
    console.log('\n3) approve');
    await run('POST', `/conversations/${conv.id}/tool-calls`, { decisions: calls.map((c: any) => ({ id: c.id, approve: true })) });
  }
  console.log('\n4) stop mid-stream');
  const res = await call('POST', `/conversations/${conv.id}/messages`, { content: 'Напиши довгий текст (500 слів) про історію інтернету.' });
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let raw = '';
  while (!raw.includes('event: text')) raw += (await reader.read()).value;
  await new Promise((r) => setTimeout(r, 800));
  console.log('  stop:', (await call('POST', `/conversations/${conv.id}/stop`)).status);
  for (let r = await reader.read(); !r.done; r = await reader.read()) raw += r.value;
  console.log('  ', raw.trim().split('\n').at(-1));
  const [last] = (await db.select().from(messages).where(eq(messages.conversationId, conv.id)).orderBy(messages.id)).slice(-1);
  console.log(`  saved: status=${last.status}, content length=${last.content.length}`);

  console.log('\n5) RAG over РГР_ТЗ.docx');
  const ragConv = await (await call('POST', '/conversations', { providerId: p.id, model: MODEL, settings: { tools: false } })).json();
  const form = new FormData();
  form.append('files', new File([await readFile(new URL('../../РГР_ТЗ.docx', import.meta.url))], 'РГР_ТЗ.docx'));
  const t0 = Date.now();
  let [file] = await (await app.request(`http://localhost/api/conversations/${ragConv.id}/files`, { method: 'POST', headers: { cookie, origin: 'http://localhost' }, body: form })).json();
  while (file.status === 'processing') {
    await new Promise((r) => setTimeout(r, 300));
    [file] = await (await call('GET', `/conversations/${ragConv.id}/files`)).json();
  }
  console.log(`  indexed: ${file.status} in ${Date.now() - t0}ms`, file.error ?? '');
  await run('POST', `/conversations/${ragConv.id}/messages`, { content: 'Яка мінімальна конфігурація сервера потрібна для системи?' });

  const saved = await (await call('GET', `/conversations/${conv.id}`)).json();
  console.log('\nhistory roles:', saved.messages.map((m: any) => `${m.role}${m.toolCalls ? '(tools)' : ''}:${m.status}`).join(' → '));
  const log = await db.select().from(generationErrors).where(eq(generationErrors.conversationId, conv.id));
  if (log.length) console.log('error log:', log.map((e) => `${e.errorType}: ${e.message}`));
} finally {
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (u) { await db.delete(generationErrors).where(eq(generationErrors.userId, u.id)); await db.delete(users).where(eq(users.id, u.id)); await removeUserUploads(u.id); }
  await db.$client.end(); mcp.close();
}
