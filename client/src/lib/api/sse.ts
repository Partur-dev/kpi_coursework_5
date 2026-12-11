// Server-Sent Events через fetch: EventSource не вміє POST, а генерація запускається саме POST-запитом
export type SseEvent = { event: string; data: any };

export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buf += decoder.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const event = parseBlock(buf.slice(0, i));
      buf = buf.slice(i + 2);
      if (event) yield event;
    }
  }
}

// Один блок SSE: рядки `event:` і `data:`; дані сервер завжди надсилає як JSON
export function parseBlock(block: string): SseEvent | null {
  let event = 'message';
  let data = '';
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data += line.slice(5).trimStart();
  }
  return data ? { event, data: JSON.parse(data) } : null;
}
