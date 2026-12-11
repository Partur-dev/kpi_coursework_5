// Стан і дії робочого діалогу (ТЗ рис. 4.5). Екземпляр живе в layout чату, тож переживає перехід
// «новий діалог» → /c/[id] посеред генерації. Компоненти лише показують стан і викликають методи.
import { goto } from '$app/navigation';
import type { ClientResponse } from 'hono/client';
import { createContext } from 'svelte';
import { ApiError, api, errorText, fail, ok, reach } from '#lib/api/client.ts';
import { readSse } from '#lib/api/sse.ts';
import type { Conversation, FileItem, GenerationSettings, Message, ToolCall } from '#lib/api/types.ts';
import { chats, loadList } from '#lib/stores/chats.svelte.ts';
import { uploadError } from './files.ts';
import { applyEvent, localMessage, type MessageExtra, type StreamState } from './stream.ts';

type Target = { providerId: number | null; model: string | null; settings: GenerationSettings };

const POLL_MS = 1500;

// Модель у списку вибору — «providerId|modelId» (id моделі сам може містити «|»)
export const modelKey = (providerId: number | null, model: string | null) => (providerId && model ? `${providerId}|${model}` : '');
const parseModelKey = (key: string) => {
  const [providerId, ...rest] = key.split('|');
  return { providerId: Number(providerId), model: rest.join('|') };
};

export class ConversationStore {
  conv = $state<Conversation | null>(null);
  // чернетка нового діалогу: модель і параметри до першого повідомлення
  draft = $state<Target>({ providerId: null, model: null, settings: {} });
  files = $state<FileItem[]>([]);
  error = $state('');
  // діалоги, відповіді яких зараз читає ця вкладка (можна перейти в інший діалог посеред генерації)
  #streaming = $state<number[]>([]);
  #live = new Map<number, Conversation>(); // об'єкти цих діалогів, у які надходять події SSE
  decisions = $state<Record<string, boolean>>({}); // рішення щодо викликів інструментів (FR-19)
  extra = $state<Record<number, MessageExtra>>({});
  #requested: number | null = null;

  target: Target = $derived(this.conv ?? this.draft);
  busy = $derived(!!this.conv && this.#streaming.includes(this.conv.id)); // потік відкритого діалогу читає ця вкладка
  last = $derived(this.conv?.messages.at(-1));
  // генерація триває — тут або в іншій вкладці / до перезавантаження сторінки (сервер її не зупиняє)
  generating = $derived(this.busy || this.last?.status === 'streaming');
  lastAssistantId = $derived(this.conv?.messages.findLast((m) => m.role === 'assistant')?.id);
  pendingCalls = $derived(this.last?.toolCalls?.filter((c) => c.status === 'pending') ?? []);
  toolResults: Record<string, string> = $derived(
    Object.fromEntries((this.conv?.messages ?? []).filter((m) => m.role === 'tool').map((m) => [m.toolCallId, m.content])),
  );

  constructor() {
    // модель для нового діалогу: остання обрана, якщо вона ще доступна, інакше перша зі списку
    $effect(() => {
      if (this.draft.model || !chats.models.length) return;
      const all = chats.models.flatMap((g) => g.models.map((m) => modelKey(g.providerId, m.id)));
      const key = all.includes(localStorage.lastModel) ? localStorage.lastModel : all[0];
      if (key) Object.assign(this.draft, parseModelKey(key));
    });

    // відповідь генерується без нас — оновлюємо історію, доки статус не зміниться
    $effect(() => {
      if (this.busy || !this.conv || this.last?.status !== 'streaming') return;
      const id = this.conv.id;
      const t = setTimeout(() => this.#refresh(id), POLL_MS);
      return () => clearTimeout(t);
    });

    // файли векторизуються у фоні (FR-28) — опитуємо статус
    $effect(() => {
      if (!this.conv || !this.files.some((f) => f.status === 'processing')) return;
      const id = this.conv.id;
      const t = setTimeout(async () => {
        const list = await ok(api.conversations[':id'].files.$get({ param: { id: String(id) } })).catch(() => null);
        if (list && this.conv?.id === id) this.files = list;
      }, POLL_MS);
      return () => clearTimeout(t);
    });
  }

  // --- Відкриття діалогу ---

  open(id: number | null) {
    this.#requested = id;
    if (id === null) {
      this.conv = null;
      this.files = [];
      this.error = '';
    } else if (this.conv?.id !== id) this.#load(id);
  }

  async #load(id: number) {
    this.error = '';
    this.decisions = {};
    try {
      const param = { id: String(id) };
      const [conv, files] = await Promise.all([ok(api.conversations[':id'].$get({ param })), ok(api.conversations[':id'].files.$get({ param }))]);
      if (this.#requested !== id) return; // користувач уже перейшов до іншого діалогу
      this.conv = this.#live.get(id) ?? conv; // повернулись до діалогу, що ще генерується тут, — показуємо живий потік
      this.files = files;
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) goto('/');
      else this.error = errorText(e);
    }
  }

  async #refresh(id: number) {
    const conv = await ok(api.conversations[':id'].$get({ param: { id: String(id) } })).catch(() => null);
    if (conv && this.conv?.id === id && !this.busy) this.conv = conv;
  }

  // Діалог створюється з першим повідомленням чи файлом
  async #ensure(): Promise<Conversation> {
    if (this.conv) return this.conv;
    const { providerId, model, settings } = this.draft;
    const created = await ok(api.conversations.$post({ json: { providerId, model, settings } }));
    this.conv = { ...created, messages: [] };
    this.#requested = created.id;
    goto(`/c/${created.id}`);
    loadList();
    return this.conv;
  }

  // --- Генерація (FR-16..FR-22) ---

  // Читає SSE-відповідь сервера і будує повідомлення по мірі надходження подій.
  // Після завершення історія перечитується з БД (справжні id повідомлень).
  async #stream(conv: Conversation, request: Promise<ClientResponse<unknown, number, string>>): Promise<boolean> {
    const id = conv.id;
    this.#streaming.push(id);
    this.#live.set(id, conv);
    this.error = '';
    const state: StreamState = { messages: conv.messages, extra: this.extra, model: conv.model };
    try {
      const res = await reach(request);
      if (!res.ok) await fail(res as unknown as Response);
      for await (const event of readSse(res.body!)) applyEvent(state, event);
      return true;
    } catch (e) {
      // помилка показується лише у своєму діалозі; обрив посеред потоку — TypeError браузера
      if (this.conv?.id === id) this.error = e instanceof ApiError ? e.message : "Зв'язок із сервером перервано. Відповідь збережеться на сервері — оновіть сторінку";
      return false;
    } finally {
      this.#streaming = this.#streaming.filter((x) => x !== id);
      this.#live.delete(id);
      if (this.conv?.id === id) this.decisions = {};
      await this.#refresh(id);
      loadList();
    }
  }

  async send(content: string): Promise<boolean> {
    if (!this.target.model) {
      this.error = 'Оберіть модель';
      return false;
    }
    try {
      const conv = await this.#ensure();
      conv.messages.push(localMessage('user', content));
      return await this.#stream(conv, api.conversations[':id'].messages.$post({ param: { id: String(conv.id) }, json: { content } }));
    } catch (e) {
      this.error = errorText(e);
      return false;
    }
  }

  regenerate() {
    const conv = this.conv!;
    conv.messages.splice(conv.messages.findLastIndex((m) => m.role === 'user') + 1);
    this.#stream(conv, api.conversations[':id'].regenerate.$post({ param: { id: String(conv.id) } }));
  }

  // Редагування повідомлення відкидає все, що було після нього, і генерує відповідь заново
  edit(message: Message, content: string) {
    const conv = this.conv!;
    conv.messages.splice(conv.messages.findIndex((m) => m.id === message.id) + 1);
    message.content = content;
    const param = { id: String(conv.id), messageId: String(message.id) };
    this.#stream(conv, api.conversations[':id'].messages[':messageId'].$patch({ param, json: { content } }));
  }

  // Рішення збираються по кожному виклику; коли вирішено всі — надсилаються разом
  decide(call: ToolCall, approve: boolean) {
    this.decisions[call.id] = approve;
    const pending = this.pendingCalls;
    if (!pending.every((c) => c.id in this.decisions)) return;
    const conv = this.conv!;
    const decisions = pending.map((c) => ({ id: c.id, approve: this.decisions[c.id] }));
    this.#stream(conv, api.conversations[':id']['tool-calls'].$post({ param: { id: String(conv.id) }, json: { decisions } }));
  }

  stop() {
    if (this.conv) ok(api.conversations[':id'].stop.$post({ param: { id: String(this.conv.id) } })).catch(() => {});
  }

  // --- Модель і параметри (FR-12, FR-14) ---

  async setModel(key: string) {
    const next = parseModelKey(key);
    localStorage.lastModel = key;
    // оптимістично: список одразу показує обрану модель; при помилці — повертаємо попередню
    const target = this.target;
    const prev = { providerId: target.providerId, model: target.model };
    Object.assign(target, next);
    if (!this.conv) return;
    try {
      await ok(api.conversations[':id'].$patch({ param: { id: String(this.conv.id) }, json: next }));
    } catch (e) {
      Object.assign(target, prev);
      this.error = errorText(e);
    }
  }

  // Кидає ApiError — форма параметрів показує його біля кнопки «Зберегти»
  async saveSettings(settings: GenerationSettings) {
    if (!this.conv) return void (this.draft.settings = settings);
    const updated = await ok(api.conversations[':id'].$patch({ param: { id: String(this.conv.id) }, json: { settings } }));
    this.conv.settings = updated.settings;
  }

  // --- Файли бази знань (FR-27..FR-29) ---

  async upload(list: FileList) {
    const invalid = uploadError(list);
    if (invalid) return void (this.error = invalid);
    try {
      const conv = await this.#ensure();
      const body = new FormData();
      for (const f of list) body.append('files', f);
      // multipart hono/client не типізує — звичайний fetch на типізовану адресу
      const res = await reach(fetch(api.conversations[':id'].files.$url({ param: { id: String(conv.id) } }), { method: 'POST', body }));
      if (!res.ok) await fail(res);
      this.files = [...this.files, ...(await res.json())];
    } catch (e) {
      this.error = errorText(e);
    }
  }

  async removeFile(file: FileItem) {
    if (!this.conv) return;
    try {
      await ok(api.conversations[':id'].files[':fileId'].$delete({ param: { id: String(this.conv.id), fileId: String(file.id) } }));
      this.files = this.files.filter((f) => f.id !== file.id);
    } catch (e) {
      this.error = errorText(e);
    }
  }
}

export const [getConversation, setConversation] = createContext<ConversationStore>();
