// Provider Adapter: нейтральний (незалежний від вендора) формат запиту й потоку відповіді.
// Решта системи працює лише з цими типами і не знає про формат API конкретного провайдера.

export type ProviderType = 'openai' | 'anthropic';

/** Дані для підключення до провайдера; ключ уже розшифрований */
export type ProviderConnection = { type: ProviderType; baseUrl: string; apiKey: string };

/** thinking — режим міркувань, який приймає модель (відомий лише для Anthropic) */
export type ModelInfo = { id: string; name: string; thinking?: 'adaptive' | 'enabled' };

export type ToolCallRequest = { id: string; name: string; arguments: unknown };

/** Репліка історії діалогу */
export type ChatTurn =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; reasoning?: string; reasoningSignature?: string; toolCalls?: ToolCallRequest[] }
  | { role: 'tool'; toolCallId: string; content: string };

/** Опис інструмента для моделі (JSON Schema аргументів) */
export type ToolSpec = { name: string; description: string; inputSchema: Record<string, unknown> };

/** Параметри генерації; не задані — типові значення моделі */
export type SamplingSettings = {
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  systemPrompt?: string;
  thinking?: boolean;
};

export type ChatRequest = {
  model: string;
  messages: ChatTurn[];
  settings: SamplingSettings;
  tools?: ToolSpec[];
  thinkingMode?: ModelInfo['thinking'];
};

export type FinishReason = 'stop' | 'length' | 'safety';

/** Уніфікований потік подій відповіді */
export type StreamPart =
  | { type: 'text' | 'reasoning'; delta: string }
  | { type: 'signature'; signature: string }
  | ({ type: 'tool_call' } & ToolCallRequest)
  | { type: 'finish'; reason: FinishReason };

/** Єдиний інтерфейс до API провайдера моделей (патерн Адаптер, NFR-17) */
export interface LlmAdapter {
  listModels(): Promise<ModelInfo[]>;
  stream(request: ChatRequest, signal: AbortSignal): AsyncGenerator<StreamPart>;
}

/** Аргументи інструмента приходять JSON-рядком частинами; невалідний JSON не валить генерацію */
export function parseToolArguments(raw: string): unknown {
  try {
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return { _raw: raw };
  }
}
