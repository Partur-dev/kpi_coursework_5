// Потокова відповідь генерації як Server-Sent Events (FR-16)
import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { PreparedGeneration } from '../services/chat/generation.ts';

export function streamGeneration(c: Context, generation: PreparedGeneration): Response {
  return streamSSE(c, async (stream) => {
    // Якщо клієнт від'єднався (закрив вкладку), генерація триває і зберігається в БД —
    // після перезавантаження користувач побачить повну відповідь. Зупинка — лише через /stop.
    await generation.stream(async ({ event, data }) => {
      if (!stream.aborted) await stream.writeSSE({ event, data: JSON.stringify(data) });
    });
  });
}
