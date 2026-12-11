// Перетворення збережених повідомлень на історію для моделі
import type { ChatTurn } from '../../adapters/llm/index.ts';
import type { Message } from '../../db/schema.ts';

/** Ім'я інструмента для моделі: унікальне серед усіх серверів і в межах ^[a-zA-Z0-9_-]{1,64}$,
 *  яке вимагають і OpenAI, і Anthropic. serverId 0 — інструмент, якого модель «вигадала». */
export const toolKey = (serverId: number, name: string) =>
  serverId ? `m${serverId}__${name.replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(0, 64) : name;

/** Порожні відповіді (зупинені до першого токена) пропускаються: провайдери відхиляють
 *  повідомлення без вмісту.
 *  Уся історія без обрізання — обрізати за контекстним вікном моделі, коли діалоги впруться в ліміт */
export function buildHistory(messages: Message[]): ChatTurn[] {
  return messages.flatMap((m): ChatTurn[] => {
    if (m.role === 'user') return [{ role: 'user', content: m.content }];
    if (m.role === 'tool') return [{ role: 'tool', toolCallId: m.toolCallId!, content: m.content }];
    const toolCalls = m.toolCalls?.map((c) => ({ id: c.id, name: toolKey(c.serverId, c.name), arguments: c.arguments }));
    if (!m.content.trim() && !toolCalls?.length) return [];
    return [
      {
        role: 'assistant',
        content: m.content,
        reasoning: m.reasoning ?? undefined,
        reasoningSignature: m.reasoningSignature ?? undefined,
        toolCalls,
      },
    ];
  });
}
