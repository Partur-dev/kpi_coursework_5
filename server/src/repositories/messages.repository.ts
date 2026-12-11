// Репозиторій повідомлень (FR-13, FR-15..FR-22). Історія лінійна: редагування й регенерація
// видаляють усе після точки зміни.
import { and, asc, desc, eq, gt } from 'drizzle-orm';
import { db, type Executor } from '../db/index.ts';
import { type Message, messages, type NewMessage } from '../db/schema.ts';

/** Поля для клієнта: без службового підпису міркувань */
const publicColumns = {
  id: messages.id,
  role: messages.role,
  content: messages.content,
  reasoning: messages.reasoning,
  toolCalls: messages.toolCalls,
  toolCallId: messages.toolCallId,
  status: messages.status,
  model: messages.model,
  createdAt: messages.createdAt,
};

export function listPublic(conversationId: number) {
  return db.select(publicColumns).from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.id));
}

export function listAll(conversationId: number): Promise<Message[]> {
  return db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.id));
}

export async function findLast(conversationId: number): Promise<Message | undefined> {
  const [last] = await db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(desc(messages.id)).limit(1);
  return last;
}

export async function findLastUserMessageId(conversationId: number, ex: Executor = db): Promise<number | undefined> {
  const [last] = await ex
    .select({ id: messages.id })
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.role, 'user')))
    .orderBy(desc(messages.id))
    .limit(1);
  return last?.id;
}

export async function insert(values: NewMessage, ex: Executor = db): Promise<number> {
  const [created] = await ex.insert(messages).values(values).returning({ id: messages.id });
  return created.id;
}

export async function insertMany(values: NewMessage[], ex: Executor = db): Promise<void> {
  if (values.length) await ex.insert(messages).values(values);
}

export async function update(id: number, patch: Partial<NewMessage>, ex: Executor = db): Promise<void> {
  await ex.update(messages).set(patch).where(eq(messages.id, id));
}

/** Змінює текст повідомлення користувача; false — такого повідомлення в діалозі немає */
export async function updateUserMessage(conversationId: number, messageId: number, content: string, ex: Executor = db): Promise<boolean> {
  const rows = await ex
    .update(messages)
    .set({ content })
    .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId), eq(messages.role, 'user')))
    .returning({ id: messages.id });
  return rows.length > 0;
}

/** Видаляє все після повідомлення messageId (гілку, що втратила актуальність) */
export async function removeAfter(conversationId: number, messageId: number, ex: Executor = db): Promise<void> {
  await ex.delete(messages).where(and(eq(messages.conversationId, conversationId), gt(messages.id, messageId)));
}

/** Відповіді, що лишились у статусі streaming після падіння сервера, позначаються помилковими */
export async function markStreamingAsError(): Promise<void> {
  await db.update(messages).set({ status: 'error' }).where(eq(messages.status, 'streaming'));
}
