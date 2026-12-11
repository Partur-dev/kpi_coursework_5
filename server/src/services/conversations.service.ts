// Діалоги: список, пошук, створення, налаштування, видалення (FR-08..FR-14)
import { type Conversation, type GenerationSettings } from '../db/schema.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import * as conversationsRepo from '../repositories/conversations.repository.ts';
import * as filesRepo from '../repositories/files.repository.ts';
import * as messagesRepo from '../repositories/messages.repository.ts';
import * as providersRepo from '../repositories/providers.repository.ts';
import { generations } from './chat/generation-registry.ts';
import * as storage from './rag/storage.ts';

export type ConversationInput = {
  title?: string;
  providerId?: number | null;
  model?: string | null;
  settings?: GenerationSettings; // замінюється цілком
};

/** Діалог користувача; чужий чи неіснуючий — NotFoundError */
export async function getOwned(userId: number, id: number): Promise<Conversation> {
  const conversation = await conversationsRepo.findOwned(id, userId);
  if (!conversation) throw new NotFoundError('Діалог не знайдено');
  return conversation;
}

async function assertOwnProvider(userId: number, providerId: number | null | undefined) {
  if (providerId != null && !(await providersRepo.findOwned(providerId, userId))) throw new ValidationError('Провайдера не знайдено');
}

export function list(userId: number, search?: string) {
  return conversationsRepo.listByUser(userId, search);
}

/** Новий діалог (FR-11), одразу з моделлю й налаштуваннями, якщо їх передано (FR-12) */
export async function create(userId: number, input: ConversationInput): Promise<Conversation> {
  await assertOwnProvider(userId, input.providerId);
  return conversationsRepo.insert({ ...input, userId, settings: input.settings ?? {} });
}

/** Діалог з повною історією (FR-13) */
export async function getWithMessages(userId: number, id: number) {
  const conversation = await getOwned(userId, id);
  return { ...conversation, messages: await messagesRepo.listPublic(conversation.id) };
}

/** Зміна назви, моделі (FR-12) і параметрів генерації (FR-14) */
export async function update(userId: number, id: number, input: ConversationInput): Promise<Conversation> {
  const conversation = await getOwned(userId, id);
  await assertOwnProvider(userId, input.providerId);
  return conversationsRepo.update(conversation.id, input);
}

/** Видалення: зупиняє генерацію; рядки файлів і векторів видаляються каскадом, самі файли — зі сховища */
export async function remove(userId: number, id: number): Promise<void> {
  const conversation = await getOwned(userId, id);
  generations.stop(conversation.id);
  const paths = await filesRepo.listStoragePaths(conversation.id);
  await conversationsRepo.remove(conversation.id);
  await storage.removeFiles(paths);
}
