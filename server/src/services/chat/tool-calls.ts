// Підтвердження викликів інструментів користувачем (FR-19)
import { transaction } from '../../db/index.ts';
import type { Conversation, Message, Provider } from '../../db/schema.ts';
import { ConflictError, ValidationError } from '../../errors.ts';
import * as messagesRepo from '../../repositories/messages.repository.ts';
import * as mcp from '../mcp.service.ts';
import { logGenerationErrors } from './error-log.ts';
import type { GenerationEvent } from './generation.ts';

export type ToolDecision = { id: string; approve: boolean };
type ToolOutcome = { id: string; content: string; isError: boolean; status: 'approved' | 'rejected' };

/** Остання відповідь діалогу, якщо вона містить виклики, що чекають на рішення користувача */
export async function findPendingToolMessage(conversationId: number): Promise<Message | undefined> {
  const last = await messagesRepo.findLast(conversationId);
  return last?.role === 'assistant' && last.toolCalls?.some((c) => c.status === 'pending') ? last : undefined;
}

/** Застосовує рішення: підтверджені виклики виконуються через MCP, відхилені отримують результат
 *  «відхилено». Повертає події tool_result для клієнта; після цього генерація продовжується,
 *  і модель бачить результати. */
export async function executeToolDecisions(conversation: Conversation, provider: Provider, decisions: ToolDecision[]): Promise<GenerationEvent[]> {
  const message = await findPendingToolMessage(conversation.id);
  if (!message) throw new ConflictError('Немає викликів інструментів, що очікують підтвердження');
  const pending = message.toolCalls!.filter((c) => c.status === 'pending');
  const approved = new Map(decisions.map((d) => [d.id, d.approve]));
  if (pending.length !== approved.size || pending.some((c) => !approved.has(c.id)))
    throw new ValidationError('Потрібне рішення щодо кожного виклику інструмента');

  // Виконуємо поза транзакцією (виклик може тривати довго) і по черзі — інструменти можуть мати
  // побічні ефекти, порядок яких важливий.
  const outcomes: ToolOutcome[] = [];
  for (const call of pending) {
    if (!approved.get(call.id)) {
      outcomes.push({ id: call.id, content: 'Користувач відхилив виклик інструмента', isError: true, status: 'rejected' });
      continue;
    }
    const result = await mcp.callTool(conversation.userId, call.serverId, call.name, call.arguments);
    outcomes.push({ id: call.id, ...result, status: 'approved' });
  }

  await transaction(async (tx) => {
    const toolCalls = message.toolCalls!.map((c) =>
      approved.has(c.id) ? { ...c, status: approved.get(c.id) ? ('approved' as const) : ('rejected' as const) } : c,
    );
    await messagesRepo.update(message.id, { toolCalls }, tx);
    await messagesRepo.insertMany(
      outcomes.map((o) => ({ conversationId: conversation.id, role: 'tool' as const, toolCallId: o.id, content: o.content })),
      tx,
    );
    const failed = outcomes.filter((o) => o.isError && o.status === 'approved');
    await logGenerationErrors(conversation, provider, failed.map((o) => ({ type: 'tool_error' as const, message: o.content })), tx);
  });
  return outcomes.map((data) => ({ event: 'tool_result', data }));
}
