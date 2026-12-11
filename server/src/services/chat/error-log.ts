// Запис помилок генерації в журнал адміністратора (FR-34).
// Назва провайдера й модель копіюються: запис переживає видалення провайдера чи користувача.
import type { Executor } from '../../db/index.ts';
import type { Conversation, GenerationErrorType, Provider } from '../../db/schema.ts';
import * as errorsRepo from '../../repositories/generation-errors.repository.ts';

export type LoggedError = { type: GenerationErrorType; message: string; detail?: string };

export function logGenerationErrors(conversation: Conversation, provider: Provider, errors: LoggedError[], ex: Executor): Promise<void> {
  return errorsRepo.insertMany(
    errors.map((e) => ({
      userId: conversation.userId,
      conversationId: conversation.id,
      providerName: provider.name,
      providerType: provider.type,
      model: conversation.model,
      errorType: e.type,
      message: e.detail ? `${e.message}: ${e.detail}` : e.message,
    })),
    ex,
  );
}
