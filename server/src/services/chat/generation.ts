// Chat Service, ядро: потокова генерація відповіді асистента (FR-16..FR-18, FR-20, NFR-05..NFR-07).
//
// Генерація проходить два етапи:
//  1. prepareGeneration — усі перевірки й зміни історії; помилка тут повертається звичайною
//     відповіддю з кодом помилки, бо потік ще не почався;
//  2. PreparedGeneration.stream — потік подій для клієнта:
//     [tool_result]* → start → [sources] → reasoning/text* → [tool_calls] → done.
import { type ChatRequest, classifyLlmError, type ToolSpec } from '../../adapters/llm/index.ts';
import { type Transaction, transaction } from '../../db/index.ts';
import type { Conversation, Provider, ToolCall } from '../../db/schema.ts';
import { ConflictError, ValidationError } from '../../errors.ts';
import * as conversationsRepo from '../../repositories/conversations.repository.ts';
import * as messagesRepo from '../../repositories/messages.repository.ts';
import * as providersRepo from '../../repositories/providers.repository.ts';
import * as mcp from '../mcp.service.ts';
import * as providers from '../providers.service.ts';
import { contextPrompt, retrieve, type Source } from '../rag/retrieval.ts';
import { type LoggedError, logGenerationErrors } from './error-log.ts';
import { generations } from './generation-registry.ts';
import { buildHistory, toolKey } from './history.ts';

export type GenerationEvent = { event: string; data: unknown };
export type Emit = (event: GenerationEvent) => Promise<void>;

/** Генерація, для якої все перевірено і підготовлено; лишилось запустити потік */
export type PreparedGeneration = { stream(emit: Emit): Promise<void> };

export type GenerationSteps = {
  /** дії до зміни історії, поза транзакцією (виклики інструментів); повертають події для клієнта */
  before?: (provider: Provider) => Promise<GenerationEvent[]>;
  /** зміна історії діалогу — в одній транзакції з позначкою активності */
  prepare?: (tx: Transaction) => Promise<void>;
};

type FinalStatus = 'complete' | 'stopped' | 'error';
type Outcome = { status: FinalStatus; toolCalls: ToolCall[] | null; error: LoggedError | null };

/** Спільний сценарій для надсилання, регенерації, редагування і продовження після інструментів */
export async function prepareGeneration(conversation: Conversation, steps: GenerationSteps): Promise<PreparedGeneration> {
  if (!conversation.providerId || !conversation.model) throw new ValidationError('Оберіть модель для діалогу');
  const controller = generations.tryReserve(conversation.id);
  if (!controller) throw new ConflictError('Відповідь у цьому діалозі ще генерується');

  try {
    const provider = await providersRepo.findById(conversation.providerId);
    if (!provider) throw new ValidationError('Провайдера діалогу не знайдено');
    const initialEvents = steps.before ? await steps.before(provider) : [];
    await transaction(async (tx) => {
      await steps.prepare?.(tx);
      await conversationsRepo.touch(conversation.id, tx);
    });

    return {
      async stream(emit) {
        let outcome: Outcome;
        try {
          for (const event of initialEvents) await emit(event);
          outcome = await generateReply(conversation, provider, controller.signal, emit);
        } finally {
          // діалог звільняється до події done: отримавши її, клієнт може одразу надсилати наступне
          generations.release(conversation.id, controller);
        }
        if (outcome.toolCalls) await emit({ event: 'tool_calls', data: { calls: outcome.toolCalls } });
        await emit({ event: 'done', data: { status: outcome.status, error: outcome.error?.message ?? null } });
      },
    };
  } catch (e) {
    generations.release(conversation.id, controller);
    throw e;
  }
}

/** Генерує відповідь асистента в потоці. Відповідь зберігається завжди: повністю, частково після
 *  зупинки (FR-20) або частково з помилкою (NFR-05). Виклики інструментів зберігаються зі статусом
 *  pending і чекають на рішення користувача (FR-19). */
async function generateReply(conversation: Conversation, provider: Provider, signal: AbortSignal, emit: Emit): Promise<Outcome> {
  const model = conversation.model!;
  const assistantId = await messagesRepo.insert({ conversationId: conversation.id, role: 'assistant', status: 'streaming', model });
  const reply = { content: '', reasoning: '', signature: '', toolCalls: [] as ToolCall[] };
  let status: FinalStatus = 'complete';
  let error: LoggedError | null = null;

  try {
    await emit({ event: 'start', data: { assistantMessageId: assistantId } });
    const { request, sources, toolsByKey } = await buildRequest(conversation, provider);
    if (sources.length) await emit({ event: 'sources', data: { sources: sources.map((s) => ({ fileName: s.fileName, fragment: s.idx + 1, score: s.score })) } });

    for await (const part of providers.adapterFor(provider).stream(request, signal)) {
      switch (part.type) {
        case 'text':
          reply.content += part.delta;
          await emit({ event: 'text', data: { delta: part.delta } });
          break;
        case 'reasoning':
          reply.reasoning += part.delta;
          await emit({ event: 'reasoning', data: { delta: part.delta } });
          break;
        case 'signature':
          reply.signature += part.signature;
          break;
        case 'tool_call': {
          // модель знає інструмент за ключем m<serverId>__<name>; зберігаємо справжні сервер і назву
          const tool = toolsByKey.get(part.name);
          reply.toolCalls.push({ id: part.id, serverId: tool?.serverId ?? 0, name: tool?.name ?? part.name, arguments: part.arguments, status: 'pending' });
          break;
        }
        case 'finish':
          if (part.reason === 'safety') {
            status = 'error';
            error = { type: 'safety_block', message: 'Відповідь заблоковано механізмами безпеки провайдера' };
          }
      }
    }
    if (signal.aborted) status = 'stopped'; // OpenAI SDK при abort не кидає помилку, а просто завершує потік
  } catch (e) {
    if (signal.aborted) status = 'stopped';
    else {
      status = 'error';
      error = classifyLlmError(e);
      if (error.type === 'provider_error') console.error(e);
    }
  }

  // Виклики інструментів зберігаються лише з повністю завершеної відповіді: для обірваної
  // модель не чекає результатів, і «висячий» виклик зламав би історію.
  const toolCalls = status === 'complete' && reply.toolCalls.length ? reply.toolCalls : null;
  // відповідь, активність діалогу і журнал помилок — однією транзакцією (NFR-06)
  await transaction(async (tx) => {
    await messagesRepo.update(
      assistantId,
      { content: reply.content, reasoning: reply.reasoning || null, reasoningSignature: reply.signature || null, toolCalls, status },
      tx,
    );
    await conversationsRepo.touch(conversation.id, tx);
    await logGenerationErrors(conversation, provider, error ? [error] : [], tx);
  });
  return { status, toolCalls, error };
}

/** Запит до моделі: історія, параметри, інструменти MCP і контекст із документів (RAG) */
async function buildRequest(conversation: Conversation, provider: Provider) {
  const model = conversation.model!;
  const settings = conversation.settings;
  const thinkingMode = settings.thinking ? await providers.thinkingModeOf(provider, model) : undefined;
  const tools = settings.tools === false ? [] : await mcp.toolsForUser(conversation.userId);
  const toolsByKey = new Map(tools.map((t) => [toolKey(t.serverId, t.name), t]));
  const messages = buildHistory(await messagesRepo.listAll(conversation.id));

  // RAG: фрагменти документів, релевантні останньому запитанню користувача, — у системний промпт
  const question = messages.findLast((t) => t.role === 'user')?.content;
  const sources: Source[] = question ? await retrieve(conversation.id, question).catch((e) => (console.error('RAG retrieve:', e), [])) : [];
  const systemPrompt = [settings.systemPrompt, sources.length ? contextPrompt(sources) : ''].filter(Boolean).join('\n\n');

  const toolSpecs: ToolSpec[] = tools.map((t) => ({ name: toolKey(t.serverId, t.name), description: t.description, inputSchema: t.inputSchema }));
  const request: ChatRequest = { model, messages, settings: { ...settings, systemPrompt }, thinkingMode, tools: toolSpecs };
  return { request, sources, toolsByKey };
}
