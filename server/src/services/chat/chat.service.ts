// Chat Service: сценарії роботи з повідомленнями діалогу (FR-16..FR-22).
// Кожен сценарій лише по-своєму готує історію, а далі запускає спільну генерацію.
import { DEFAULT_CONVERSATION_TITLE } from '../../db/schema.ts';
import { ConflictError, NotFoundError, ValidationError } from '../../errors.ts';
import * as conversationsRepo from '../../repositories/conversations.repository.ts';
import * as messagesRepo from '../../repositories/messages.repository.ts';
import * as conversations from '../conversations.service.ts';
import { type PreparedGeneration, prepareGeneration } from './generation.ts';
import { generations } from './generation-registry.ts';
import { executeToolDecisions, findPendingToolMessage, type ToolDecision } from './tool-calls.ts';

const TITLE_LENGTH = 60;

/** Надіслати повідомлення й отримати потокову відповідь (FR-16, FR-17) */
export async function sendMessage(userId: number, conversationId: number, content: string): Promise<PreparedGeneration> {
  const conversation = await conversations.getOwned(userId, conversationId);
  return prepareGeneration(conversation, {
    async prepare(tx) {
      // провайдери вимагають результат на кожен виклик інструмента перед новим повідомленням
      if (await findPendingToolMessage(conversation.id)) throw new ConflictError('Спершу підтвердіть або відхиліть виклики інструментів');
      await messagesRepo.insert({ conversationId: conversation.id, role: 'user', content }, tx);
      // Назва = початок першого повідомлення, без окремого запиту до моделі
      if (conversation.title === DEFAULT_CONVERSATION_TITLE)
        await conversationsRepo.update(conversation.id, { title: content.slice(0, TITLE_LENGTH) }, tx);
    },
  });
}

/** Регенерація: прибрати все після останнього повідомлення користувача і згенерувати заново (FR-21) */
export async function regenerate(userId: number, conversationId: number): Promise<PreparedGeneration> {
  const conversation = await conversations.getOwned(userId, conversationId);
  return prepareGeneration(conversation, {
    async prepare(tx) {
      const lastUserMessageId = await messagesRepo.findLastUserMessageId(conversation.id, tx);
      if (!lastUserMessageId) throw new ValidationError('У діалозі немає повідомлень для регенерації');
      await messagesRepo.removeAfter(conversation.id, lastUserMessageId, tx);
    },
  });
}

/** Редагування повідомлення користувача: подальша гілка видаляється і генерується заново (FR-22) */
export async function editMessage(userId: number, conversationId: number, messageId: number, content: string): Promise<PreparedGeneration> {
  const conversation = await conversations.getOwned(userId, conversationId);
  return prepareGeneration(conversation, {
    async prepare(tx) {
      if (!(await messagesRepo.updateUserMessage(conversation.id, messageId, content, tx))) throw new NotFoundError('Повідомлення не знайдено');
      await messagesRepo.removeAfter(conversation.id, messageId, tx);
    },
  });
}

/** Рішення щодо викликів інструментів і продовження генерації з їхніми результатами (FR-19) */
export async function resolveToolCalls(userId: number, conversationId: number, decisions: ToolDecision[]): Promise<PreparedGeneration> {
  const conversation = await conversations.getOwned(userId, conversationId);
  return prepareGeneration(conversation, {
    before: (provider) => executeToolDecisions(conversation, provider, decisions),
  });
}

/** Примусова зупинка; часткова відповідь зберігається зі статусом stopped (FR-20) */
export async function stop(userId: number, conversationId: number): Promise<void> {
  const conversation = await conversations.getOwned(userId, conversationId);
  if (!generations.stop(conversation.id)) throw new ConflictError('Генерація не виконується');
}

/** Після перезапуску сервера: відповіді, що генерувались у момент падіння, позначаються помилковими */
export function recoverInterrupted(): Promise<void> {
  return messagesRepo.markStreamingAsError();
}
