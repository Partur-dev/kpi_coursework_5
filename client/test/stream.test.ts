// Чиста логіка клієнта: розбір SSE, побудова відповіді з подій генерації, перевірка файлів — без браузера і сервера
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseBlock, readSse } from '../src/lib/api/sse.ts';
import { uploadError } from '../src/lib/chat/files.ts';
import { applyEvent, localMessage, type StreamState } from '../src/lib/chat/stream.ts';

test('SSE: подія розбирається навіть якщо блок розірвано між чанками', async () => {
  const chunks = ['event: text\ndata: {"del', 'ta":"При"}\n\nevent: done\n', 'data: {"status":"complete"}\n\n'];
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const s of chunks) c.enqueue(new TextEncoder().encode(s));
      c.close();
    },
  });
  const events = [];
  for await (const e of readSse(body)) events.push(e);
  assert.deepEqual(events, [
    { event: 'text', data: { delta: 'При' } },
    { event: 'done', data: { status: 'complete' } },
  ]);
  assert.equal(parseBlock(': коментар'), null);
});

test('генерація: start → reasoning → text → sources → done', () => {
  const s: StreamState = { messages: [localMessage('user', 'Питання')], extra: {}, model: 'm1' };
  applyEvent(s, { event: 'text', data: { delta: 'загублено' } }); // до start — ігнорується
  applyEvent(s, { event: 'start', data: { assistantMessageId: 7 } });
  applyEvent(s, { event: 'reasoning', data: { delta: 'Думаю' } });
  applyEvent(s, { event: 'text', data: { delta: 'Від' } });
  applyEvent(s, { event: 'text', data: { delta: 'повідь' } });
  applyEvent(s, { event: 'sources', data: { sources: [{ fileName: 'a.txt', fragment: 1, score: 0.9 }] } });
  applyEvent(s, { event: 'done', data: { status: 'error', error: 'Ліміт' } });

  const answer = s.messages[1];
  assert.equal(s.messages.length, 2);
  assert.deepEqual([answer.id, answer.model, answer.reasoning, answer.content, answer.status], [7, 'm1', 'Думаю', 'Відповідь', 'error']);
  assert.deepEqual(s.extra[7], { sources: [{ fileName: 'a.txt', fragment: 1, score: 0.9 }], error: 'Ліміт' });
});

test('інструменти: результат оновлює статус виклику і додає повідомлення tool', () => {
  const call = { id: 'c1', serverId: 1, name: 'add', arguments: { a: 1 }, status: 'pending' as const };
  const s: StreamState = { messages: [localMessage('assistant', '', { id: 3, toolCalls: [call] })], extra: {}, model: null };
  applyEvent(s, { event: 'tool_result', data: { id: 'c1', status: 'approved', content: '2' } });
  assert.equal(s.messages[0].toolCalls![0].status, 'approved');
  assert.deepEqual([s.messages[1].role, s.messages[1].toolCallId, s.messages[1].content], ['tool', 'c1', '2']);
});

test('файли: ліміти кількості й розміру перевіряються до відправки', () => {
  const mb = 1024 * 1024;
  assert.equal(uploadError([{ name: 'a.txt', size: 10 * mb }]), '');
  assert.equal(uploadError([{ name: 'big.pdf', size: 10 * mb + 1 }]), '«big.pdf»: файл більший за 10 МБ');
  assert.equal(uploadError(Array.from({ length: 6 }, (_, i) => ({ name: `${i}.txt`, size: 1 }))), 'Не більше 5 файлів за раз');
});
