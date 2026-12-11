// Точка входу Provider Adapter: створення адаптера за типом провайдера
import { AnthropicAdapter } from './anthropic.adapter.ts';
import { OpenAIAdapter } from './openai.adapter.ts';
import type { LlmAdapter, ProviderConnection, ProviderType } from './types.ts';

export * from './errors.ts';
export * from './types.ts';

/** Офіційні адреси API, якщо користувач не вказав власну */
export const DEFAULT_BASE_URL: Record<ProviderType, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com', // SDK сам додає /v1
};

export function createLlmAdapter(connection: ProviderConnection): LlmAdapter {
  return connection.type === 'anthropic' ? new AnthropicAdapter(connection) : new OpenAIAdapter(connection);
}
