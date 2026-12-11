// Адаптер OpenAI-сумісних API (OpenAI, OpenRouter, Groq, DeepSeek, Ollama, LM Studio, vLLM…).
// Використовується Chat Completions, а не новіший Responses API: саме його підтримують усі сумісні провайдери.
import OpenAI from 'openai';
import { type ChatRequest, type ChatTurn, type FinishReason, type LlmAdapter, type ModelInfo, parseToolArguments, type ProviderConnection, type StreamPart } from './types.ts';

// Евристика за назвою — /models віддає і не-чатові моделі
const NON_CHAT_MODEL = /embed|tts|whisper|transcribe|dall-e|gpt-image|sora|moderation|babbage|davinci/i;

// Міркування не входять у стандарт Chat Completions: DeepSeek/vLLM/LM Studio шлють
// reasoning_content, OpenRouter/Ollama — reasoning. Сам OpenAI тексту міркувань не віддає.
type DeltaWithReasoning = OpenAI.ChatCompletionChunk.Choice.Delta & { reasoning_content?: string; reasoning?: string };

export class OpenAIAdapter implements LlmAdapter {
  readonly #connection: ProviderConnection;

  constructor(connection: ProviderConnection) {
    this.#connection = connection;
  }

  async listModels(): Promise<ModelInfo[]> {
    const models: ModelInfo[] = [];
    // для списку моделей не чекаємо довго і не повторюємо: краще швидко показати помилку
    for await (const m of this.#client({ timeout: 10_000, maxRetries: 0 }).models.list()) {
      if (NON_CHAT_MODEL.test(m.id)) continue;
      // OpenRouter та інші додають людську назву в поле name
      const name = 'name' in m && typeof m.name === 'string' ? m.name : m.id;
      models.push({ id: m.id, name });
    }
    return models.sort((a, b) => a.name.localeCompare(b.name));
  }

  async *stream(request: ChatRequest, signal: AbortSignal): AsyncGenerator<StreamPart> {
    const s = request.settings;
    const messages = toOpenAIMessages(request.messages);
    if (s.systemPrompt) messages.unshift({ role: 'system', content: s.systemPrompt });

    const stream = await this.#client({ maxRetries: 1 }).chat.completions.create(
      {
        model: request.model,
        messages,
        stream: true,
        ...(request.tools?.length && {
          tools: request.tools.map((t) => ({
            type: 'function' as const,
            function: { name: t.name, description: t.description, parameters: t.inputSchema },
          })),
        }),
        // лише явно задані параметри: reasoning-моделі відхиляють нестандартні temperature/top_p
        temperature: s.temperature,
        top_p: s.topP,
        ...(s.maxTokens && { [this.#maxTokensParam()]: s.maxTokens }),
      },
      { signal },
    );

    let reason: FinishReason = 'stop';
    // виклики інструментів приходять фрагментами, згрупованими за index
    const calls = new Map<number, { id: string; name: string; args: string }>();
    for await (const chunk of stream) {
      const choice = chunk.choices[0];
      if (!choice) continue;
      const delta = choice.delta as DeltaWithReasoning;
      const reasoning = delta.reasoning_content ?? delta.reasoning;
      if (reasoning) yield { type: 'reasoning', delta: reasoning };
      if (delta.content) yield { type: 'text', delta: delta.content };
      for (const fragment of delta.tool_calls ?? []) {
        const call = calls.get(fragment.index) ?? { id: '', name: '', args: '' };
        if (fragment.id) call.id = fragment.id;
        if (fragment.function?.name) call.name += fragment.function.name;
        if (fragment.function?.arguments) call.args += fragment.function.arguments;
        calls.set(fragment.index, call);
      }
      if (choice.finish_reason === 'length') reason = 'length';
      if (choice.finish_reason === 'content_filter') reason = 'safety';
    }
    // не покладаємося на finish_reason === 'tool_calls': частина сумісних провайдерів шле 'stop'
    for (const [i, c] of calls) yield { type: 'tool_call', id: c.id || `call_${i}`, name: c.name, arguments: parseToolArguments(c.args) };
    yield { type: 'finish', reason };
  }

  #client(options: { timeout?: number; maxRetries?: number }): OpenAI {
    return new OpenAI({ apiKey: this.#connection.apiKey, baseURL: this.#connection.baseUrl, ...options });
  }

  // офіційний OpenAI для нових моделей приймає лише max_completion_tokens, сумісні — max_tokens
  #maxTokensParam(): 'max_completion_tokens' | 'max_tokens' {
    return new URL(this.#connection.baseUrl).hostname === 'api.openai.com' ? 'max_completion_tokens' : 'max_tokens';
  }
}

function toOpenAIMessages(turns: ChatTurn[]): OpenAI.ChatCompletionMessageParam[] {
  return turns.map((t): OpenAI.ChatCompletionMessageParam => {
    if (t.role === 'user') return { role: 'user', content: t.content };
    if (t.role === 'tool') return { role: 'tool', tool_call_id: t.toolCallId, content: t.content };
    return {
      role: 'assistant',
      content: t.content || null,
      ...(t.toolCalls?.length && {
        tool_calls: t.toolCalls.map((c) => ({
          id: c.id,
          type: 'function' as const,
          function: { name: c.name, arguments: JSON.stringify(c.arguments) },
        })),
      }),
    };
  });
}
