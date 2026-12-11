// Облік провайдерів моделей (FR-23, FR-24) і каталог доступних моделей (FR-12)
import { createLlmAdapter, DEFAULT_BASE_URL, classifyLlmError, type LlmAdapter, type ModelInfo, type ProviderType } from '../adapters/llm/index.ts';
import type { Provider } from '../db/schema.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { decrypt, encrypt } from '../lib/crypto.ts';
import { TtlCache } from '../lib/ttl-cache.ts';
import * as providersRepo from '../repositories/providers.repository.ts';

/** Провайдер для клієнта: ключ ніколи не повертається, лише останні 4 символи, щоб його впізнати */
export type ProviderView = Omit<Provider, 'apiKey' | 'userId'> & { apiKeyHint: string };

const toView = ({ apiKey, userId: _, ...p }: Provider): ProviderView => ({ ...p, apiKeyHint: `••••${decrypt(apiKey).slice(-4)}` });

export type ProviderInput = {
  name: string;
  type: ProviderType;
  baseUrl?: string; // не вказано — офіційна адреса для обраного типу
  apiKey: string;
  models?: string[]; // список доступних моделей (UC-08); порожній — усі
};

/** Адаптер API провайдера з розшифрованим ключем */
export function adapterFor(provider: Provider): LlmAdapter {
  return createLlmAdapter({ type: provider.type, baseUrl: provider.baseUrl, apiKey: decrypt(provider.apiKey) });
}

export async function list(userId: number): Promise<ProviderView[]> {
  return (await providersRepo.listByUser(userId)).map(toView);
}

export async function create(userId: number, input: ProviderInput): Promise<ProviderView> {
  const created = await providersRepo.insert({
    userId,
    name: input.name,
    type: input.type,
    baseUrl: input.baseUrl ?? DEFAULT_BASE_URL[input.type],
    apiKey: encrypt(input.apiKey),
    models: input.models ?? [],
  });
  return toView(created);
}

/** Часткове оновлення; ключ не передано — лишається старий (клієнт його не знає) */
export async function update(userId: number, id: number, input: Partial<ProviderInput>): Promise<ProviderView> {
  // Зміна адреси чи типу вимагає ключ заново: інакше збережений ключ можна було б
  // «перенаправити» на чужий сервер, не знаючи його.
  if ((input.baseUrl !== undefined || input.type !== undefined) && !input.apiKey)
    throw new ValidationError('При зміні адреси чи типу вкажіть API-ключ заново');
  const patch: Parameters<typeof providersRepo.updateOwned>[2] = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.type !== undefined) patch.type = input.type;
  if (input.baseUrl !== undefined) patch.baseUrl = input.baseUrl;
  if (input.apiKey !== undefined) patch.apiKey = encrypt(input.apiKey);
  if (input.models !== undefined) patch.models = input.models;
  if (Object.keys(patch).length === 0) throw new ValidationError('Немає змін');
  const updated = await providersRepo.updateOwned(id, userId, patch);
  if (!updated) throw new NotFoundError('Провайдера не знайдено');
  return toView(updated);
}

export async function remove(userId: number, id: number): Promise<void> {
  if (!(await providersRepo.removeOwned(id, userId))) throw new NotFoundError('Провайдера не знайдено');
  modelCache.delete(id);
}

// --- Каталог моделей ---
// Список моделей провайдера кешується на 10 хв; редагування провайдера (updatedAt) інвалідовує кеш.
const modelCache = new TtlCache<number, ModelInfo[]>(10 * 60_000);

export function modelsOf(provider: Provider, refresh = false): Promise<ModelInfo[]> {
  return modelCache.getOrLoad(provider.id, provider.updatedAt.getTime(), () => adapterFor(provider).listModels(), refresh);
}

/** Режим міркувань моделі (для Anthropic); невідомо — undefined */
export async function thinkingModeOf(provider: Provider, model: string): Promise<ModelInfo['thinking']> {
  const models = await modelsOf(provider).catch(() => []);
  return models.find((m) => m.id === model)?.thinking;
}

export type ProviderModels = { providerId: number; providerName: string; type: ProviderType; models: ModelInfo[]; error: string | null };

/** Моделі всіх провайдерів користувача. Провайдери опитуються паралельно, і недоступний не ламає
 *  решту — він повертається з полем error (NFR-07). Якщо задано список моделей, лишаються лише вони;
 *  якщо /models недоступний, моделі беруться зі списку як є (провайдери без /models). */
export async function catalog(userId: number, refresh: boolean): Promise<ProviderModels[]> {
  const providers = await providersRepo.listByUser(userId);
  const results = await Promise.allSettled(providers.map((p) => modelsOf(p, refresh)));
  return providers.map((p, i) => {
    const result = results[i];
    const allowed = new Set(p.models);
    const models =
      result.status === 'fulfilled'
        ? result.value.filter((m) => !allowed.size || allowed.has(m.id))
        : p.models.map((id) => ({ id, name: id }));
    return {
      providerId: p.id,
      providerName: p.name,
      type: p.type,
      models,
      error: result.status === 'rejected' ? classifyLlmError(result.reason).message : null,
    };
  });
}
