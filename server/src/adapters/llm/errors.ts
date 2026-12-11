// Класифікація помилок провайдерів для журналу адміністратора (FR-34) і повідомлення користувачу (NFR-07)
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';

export type LlmErrorType = 'auth' | 'rate_limit' | 'timeout' | 'network' | 'provider_error' | 'safety_block';

/** message — для користувача; detail — сирий текст провайдера, лише для журналу адміністратора.
 *  Користувачу його не показуємо: інакше адреса «провайдера» на внутрішній сервіс стала б
 *  способом читати відповіді цього сервісу (SSRF). */
export type ClassifiedLlmError = { type: LlmErrorType; message: string; detail?: string };

export function classifyLlmError(e: unknown): ClassifiedLlmError {
  if (e instanceof OpenAI.APIConnectionTimeoutError || e instanceof Anthropic.APIConnectionTimeoutError)
    return { type: 'timeout', message: 'Провайдер не відповів вчасно' };
  if (e instanceof OpenAI.APIError || e instanceof Anthropic.APIError) {
    if (e.status === 401 || e.status === 403) return { type: 'auth', message: 'Невірний API-ключ або немає доступу' };
    if (e.status === 429) return { type: 'rate_limit', message: 'Перевищено ліміт запитів провайдера' };
    if (e.status === undefined) return { type: 'network', message: 'Провайдер недоступний (мережа або таймаут)' };
    if (e.status === 404) return { type: 'provider_error', message: 'Не знайдено у провайдера: перевірте адресу та назву моделі' };
    return { type: 'provider_error', message: `Помилка провайдера (${e.status})`, detail: e.message.slice(0, 1000) };
  }
  return { type: 'provider_error', message: 'Не вдалося звернутися до провайдера' };
}
