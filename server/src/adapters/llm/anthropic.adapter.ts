// Адаптер Anthropic-сумісних API (Messages API)
import Anthropic from '@anthropic-ai/sdk';
import { type ChatRequest, type ChatTurn, type FinishReason, type LlmAdapter, type ModelInfo, parseToolArguments, type ProviderConnection, type StreamPart } from './types.ts';

// Anthropic вимагає max_tokens; 8192 вміщається в ліміт виводу всіх актуальних моделей
const DEFAULT_MAX_TOKENS = 8192;

export class AnthropicAdapter implements LlmAdapter {
  readonly #connection: ProviderConnection;

  constructor(connection: ProviderConnection) {
    this.#connection = connection;
  }

  async listModels(): Promise<ModelInfo[]> {
    const models: ModelInfo[] = [];
    for await (const m of this.#client({ timeout: 10_000, maxRetries: 0 }).models.list({ limit: 100 })) {
      const t = m.capabilities?.thinking;
      const thinking = t?.types.adaptive.supported ? 'adaptive' : t?.types.enabled.supported ? 'enabled' : undefined;
      models.push({ id: m.id, name: m.display_name, ...(thinking && { thinking }) });
    }
    return models;
  }

  async *stream(request: ChatRequest, signal: AbortSignal): AsyncGenerator<StreamPart> {
    const s = request.settings;
    const maxTokens = s.maxTokens ?? DEFAULT_MAX_TOKENS;
    const thinking = thinkingConfig(request, maxTokens);

    const stream = await this.#client({ maxRetries: 1 }).messages.create(
      {
        model: request.model,
        max_tokens: maxTokens,
        system: s.systemPrompt || undefined,
        messages: toAnthropicMessages(request.messages),
        stream: true,
        ...(request.tools?.length && {
          tools: request.tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
          })),
        }),
        // з увімкненими міркуваннями Anthropic не дозволяє змінювати temperature/top_p
        ...(thinking ? { thinking } : { temperature: s.temperature, top_p: s.topP }),
      },
      { signal },
    );

    let reason: FinishReason = 'stop';
    const toolBlocks = new Map<number, { id: string; name: string; json: string }>();
    for await (const event of stream) {
      if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') {
        toolBlocks.set(event.index, { id: event.content_block.id, name: event.content_block.name, json: '' });
      } else if (event.type === 'content_block_delta') {
        const d = event.delta;
        if (d.type === 'text_delta') yield { type: 'text', delta: d.text };
        else if (d.type === 'thinking_delta') yield { type: 'reasoning', delta: d.thinking };
        else if (d.type === 'signature_delta') yield { type: 'signature', signature: d.signature };
        else if (d.type === 'input_json_delta') toolBlocks.get(event.index)!.json += d.partial_json;
      } else if (event.type === 'content_block_stop' && toolBlocks.has(event.index)) {
        const block = toolBlocks.get(event.index)!;
        yield { type: 'tool_call', id: block.id, name: block.name, arguments: parseToolArguments(block.json) };
      } else if (event.type === 'message_delta' && event.delta.stop_reason) {
        if (event.delta.stop_reason === 'max_tokens') reason = 'length';
        if (event.delta.stop_reason === 'refusal') reason = 'safety';
      }
    }
    yield { type: 'finish', reason };
  }

  #client(options: { timeout?: number; maxRetries?: number }): Anthropic {
    return new Anthropic({ apiKey: this.#connection.apiKey, baseURL: this.#connection.baseUrl, ...options });
  }
}

const MIN_THINKING_BUDGET = 1024;

// display: 'summarized' — щоб модель повертала текст міркувань для показу (FR-18)
// Режим 'enabled' вимагає 1024 ≤ budget_tokens < max_tokens, тож при меншому ліміті відповіді
// міркування не вмикаються — інакше API повертає 400
export function thinkingConfig(request: Pick<ChatRequest, 'settings' | 'thinkingMode'>, maxTokens: number) {
  if (!request.settings.thinking) return undefined;
  if (request.thinkingMode === 'adaptive') return { type: 'adaptive', display: 'summarized' } as const;
  if (maxTokens <= MIN_THINKING_BUDGET) return undefined;
  return { type: 'enabled', budget_tokens: Math.max(MIN_THINKING_BUDGET, Math.floor(maxTokens / 2)), display: 'summarized' } as const;
}

function toAnthropicMessages(turns: ChatTurn[]): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  for (const t of turns) {
    if (t.role === 'user') {
      out.push({ role: 'user', content: t.content });
    } else if (t.role === 'assistant') {
      const content: Anthropic.ContentBlockParam[] = [];
      // блок міркувань з підписом обов'язковий перед tool_use, якщо thinking увімкнено
      if (t.reasoningSignature) content.push({ type: 'thinking', thinking: t.reasoning ?? '', signature: t.reasoningSignature });
      if (t.content) content.push({ type: 'text', text: t.content });
      for (const call of t.toolCalls ?? [])
        content.push({ type: 'tool_use', id: call.id, name: call.name, input: call.arguments as Record<string, unknown> });
      out.push({ role: 'assistant', content });
    } else {
      // результати кількох інструментів мають іти одним повідомленням користувача
      const block = { type: 'tool_result' as const, tool_use_id: t.toolCallId, content: t.content };
      const prev = out.at(-1);
      if (prev?.role === 'user' && Array.isArray(prev.content) && prev.content.every((b) => b.type === 'tool_result')) prev.content.push(block);
      else out.push({ role: 'user', content: [block] });
    }
  }
  return out;
}
