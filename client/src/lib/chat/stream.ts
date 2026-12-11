// Застосування подій SSE генерації до історії діалогу (FR-16..FR-19, FR-29).
// Чиста логіка без Svelte і мережі — перевіряється окремо (test/stream.test.ts).
import type { SseEvent } from '../api/sse.ts';
import type { Message, Source } from '../api/types.ts';

// Те, чого немає в історії з БД: джерела RAG і текст помилки — за id відповіді
export type MessageExtra = { sources?: Source[]; error?: string | null };

export type StreamState = {
  messages: Message[];
  extra: Record<number, MessageExtra>;
  model: string | null;
  current?: Message; // відповідь, що зараз генерується
};

// Повідомлення, створене на клієнті до перечитування історії (id 0 — ще не відомий)
export const localMessage = (role: Message['role'], content: string, fields: Partial<Message> = {}): Message => ({
  id: 0,
  role,
  content,
  reasoning: null,
  toolCalls: null,
  toolCallId: null,
  model: null,
  status: 'complete',
  createdAt: new Date().toISOString(),
  ...fields,
});

export function applyEvent(s: StreamState, { event, data }: SseEvent) {
  switch (event) {
    case 'tool_result': // результат підтвердженого інструмента — перед новою відповіддю моделі
      for (const m of s.messages) for (const call of m.toolCalls ?? []) if (call.id === data.id) call.status = data.status;
      s.messages.push(localMessage('tool', data.content, { toolCallId: data.id }));
      return;
    case 'start':
      s.messages.push(localMessage('assistant', '', { id: data.assistantMessageId, status: 'streaming', model: s.model }));
      s.current = s.messages.at(-1);
      return;
  }
  const cur = s.current;
  if (!cur) return;
  switch (event) {
    case 'sources':
      s.extra[cur.id] = { ...s.extra[cur.id], sources: data.sources };
      break;
    case 'reasoning':
      cur.reasoning = (cur.reasoning ?? '') + data.delta;
      break;
    case 'text':
      cur.content += data.delta;
      break;
    case 'tool_calls':
      cur.toolCalls = data.calls;
      break;
    case 'done':
      cur.status = data.status;
      s.extra[cur.id] = { ...s.extra[cur.id], error: data.error };
      break;
  }
}
