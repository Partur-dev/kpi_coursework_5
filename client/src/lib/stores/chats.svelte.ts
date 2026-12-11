// Список діалогів з пошуком (FR-09, FR-10) і каталог доступних моделей (FR-12) —
// спільні для бічної панелі, діалогу та сторінки інтеграцій
import { api, ok } from '#lib/api/client.ts';
import type { ConversationItem, ModelGroup } from '#lib/api/types.ts';

export const chats = $state({ list: [] as ConversationItem[], q: '', models: [] as ModelGroup[], modelsLoaded: false });

export async function loadList() {
  chats.list = await ok(api.conversations.$get({ query: chats.q ? { q: chats.q } : {} }));
}

export async function loadModels(refresh = false) {
  chats.models = await ok(api.models.$get({ query: refresh ? { refresh: '1' } : {} }));
  chats.modelsLoaded = true;
}

export async function removeConversation(id: number) {
  await ok(api.conversations[':id'].$delete({ param: { id: String(id) } }));
  await loadList();
}

// UC-07: без жодного провайдера створити діалог неможливо
export const hasProviders = () => chats.models.length > 0;
