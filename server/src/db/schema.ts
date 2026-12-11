// Схема БД «Агрегатор AI-чатботів» (PostgreSQL 18 + pgvector).
// Зовнішні ключі каскадні там, де дані належать власнику: видалення користувача,
// діалогу чи файлу прибирає все залежне (FR-29, FR-33).
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  vector,
} from 'drizzle-orm/pg-core';

const id = () => bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();
const ref = () => bigint({ mode: 'number' });
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date());

export const userRole = pgEnum('user_role', ['user', 'admin']);
export const providerType = pgEnum('provider_type', ['openai', 'anthropic']);
export const messageRole = pgEnum('message_role', ['user', 'assistant', 'tool']);
// streaming → complete | stopped (FR-20) | error (NFR-05); часткова відповідь лишається в content
export const messageStatus = pgEnum('message_status', ['streaming', 'complete', 'stopped', 'error']);
export const fileStatus = pgEnum('file_status', ['processing', 'ready', 'error']);
export const errorType = pgEnum('generation_error_type', [
  'auth',
  'rate_limit',
  'timeout',
  'network',
  'provider_error',
  'safety_block',
  'tool_error',
]);

// Користувачі (FR-02..FR-07, FR-30..FR-33)
export const users = pgTable(
  'users',
  {
    id: id(),
    email: text().notNull(),
    name: text().notNull().default(''),
    passwordHash: text().notNull(), // scrypt (NFR-08)
    role: userRole().notNull().default('user'),
    isBlocked: boolean().notNull().default(false), // FR-32
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('users_email_key').on(sql`lower(${t.email})`)], // унікальність без регістру (FR-03)
);

// Сесії: непрозорий токен, у БД лише його SHA-256. Вихід = видалення рядка (FR-05, NFR-09).
export const sessions = pgTable(
  'sessions',
  {
    tokenHash: text().primaryKey(),
    userId: ref().notNull().references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId)],
);

// Підключення до провайдерів LLM (FR-24). type визначає адаптер (NFR-17).
export const providers = pgTable(
  'providers',
  {
    id: id(),
    userId: ref().notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    type: providerType().notNull(),
    baseUrl: text().notNull(),
    apiKey: text().notNull(), // шифрується AES-256-GCM на рівні застосунку
    // доступні моделі (UC-08): порожньо — всі, що віддає /models; інакше лише ці.
    // Для провайдерів без /models цей список — єдине джерело моделей.
    models: jsonb().$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId)],
);

// Підключення до MCP-серверів (FR-25), транспорт Streamable HTTP.
export const mcpServers = pgTable(
  'mcp_servers',
  {
    id: id(),
    userId: ref().notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    url: text().notNull(),
    headers: text().notNull().default(''), // JSON заголовків (напр. Authorization), шифрується як apiKey
    enabled: boolean().notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId)],
);

// Параметри генерації діалогу (FR-14).
// Jsonb замість колонок — набір параметрів різниться між провайдерами
export type GenerationSettings = {
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  systemPrompt?: string;
  thinking?: boolean;
  tools?: boolean; // false — не передавати моделі інструменти MCP (для моделей без tool calling)
};

export const DEFAULT_CONVERSATION_TITLE = 'Новий діалог';

// Діалоги (FR-08..FR-14). updatedAt = остання активність, за нею сортується список (FR-09).
export const conversations = pgTable(
  'conversations',
  {
    id: id(),
    userId: ref().notNull().references(() => users.id, { onDelete: 'cascade' }),
    title: text().notNull().default(DEFAULT_CONVERSATION_TITLE),
    // провайдера можна видалити — діалог лишається, просто без моделі
    providerId: ref().references(() => providers.id, { onDelete: 'set null' }),
    model: text(),
    settings: jsonb().$type<GenerationSettings>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId, t.updatedAt.desc())],
);

// Виклик інструмента, ініційований моделлю (FR-19).
export type ToolCall = {
  id: string;
  serverId: number;
  name: string;
  arguments: unknown;
  status: 'pending' | 'approved' | 'rejected';
};

// Повідомлення (FR-13, FR-15..FR-22). Історія лінійна: редагування/регенерація
// видаляють повідомлення після точки зміни і генерують заново (FR-21, FR-22).
export const messages = pgTable(
  'messages',
  {
    id: id(),
    conversationId: ref().notNull().references(() => conversations.id, { onDelete: 'cascade' }),
    role: messageRole().notNull(),
    content: text().notNull().default(''),
    reasoning: text(), // проміжні міркування thinking-моделей (FR-18)
    // підпис блоку міркувань Anthropic: його треба повернути разом із результатом інструмента
    reasoningSignature: text(),
    toolCalls: jsonb().$type<ToolCall[]>(),
    toolCallId: text(), // для role='tool': на який виклик це результат
    status: messageStatus().notNull().default('complete'),
    model: text(), // якою моделлю згенеровано (модель діалогу може змінитись)
    createdAt: createdAt(),
  },
  (t) => [index().on(t.conversationId, t.id)],
);

// Файли бази знань діалогу (FR-26..FR-29). Сам файл — у локальному сховищі, тут метадані.
export const files = pgTable(
  'files',
  {
    id: id(),
    conversationId: ref().notNull().references(() => conversations.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    mimeType: text().notNull(),
    sizeBytes: integer().notNull(),
    storagePath: text().notNull(),
    status: fileStatus().notNull().default('processing'),
    error: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.conversationId), check('files_size_positive', sql`${t.sizeBytes} > 0`)],
);

// Чанки з ембеддингами для RAG-пошуку (FR-28).
// 384 — розмірність локальної multilingual-e5-small (без API-ключа, розуміє українську).
// Інша модель ембеддингів = нова розмірність + переіндексація.
export const EMBEDDING_DIMENSIONS = 384;
export const chunks = pgTable(
  'chunks',
  {
    id: id(),
    fileId: ref().notNull().references(() => files.id, { onDelete: 'cascade' }),
    idx: integer().notNull(), // порядковий номер чанка у файлі
    content: text().notNull(),
    embedding: vector({ dimensions: EMBEDDING_DIMENSIONS }).notNull(),
  },
  (t) => [
    unique().on(t.fileId, t.idx),
    index('chunks_embedding_idx').using('hnsw', t.embedding.op('vector_cosine_ops')),
  ],
);

// Журнал помилок генерації для адміністратора (FR-34).
// Назва провайдера й модель копіюються: запис переживає видалення провайдера чи користувача.
export const generationErrors = pgTable(
  'generation_errors',
  {
    id: id(),
    userId: ref().references(() => users.id, { onDelete: 'set null' }),
    conversationId: ref().references(() => conversations.id, { onDelete: 'set null' }),
    providerName: text().notNull(),
    providerType: providerType().notNull(),
    model: text(),
    errorType: errorType().notNull(),
    message: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.createdAt.desc())],
);

// --- Типи сутностей (рядок таблиці і дані для вставки) ---
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type Provider = typeof providers.$inferSelect;
export type NewProvider = typeof providers.$inferInsert;
export type McpServer = typeof mcpServers.$inferSelect;
export type NewMcpServer = typeof mcpServers.$inferInsert;
export type Conversation = typeof conversations.$inferSelect;
export type NewConversation = typeof conversations.$inferInsert;
export type Message = typeof messages.$inferSelect;
export type NewMessage = typeof messages.$inferInsert;
export type StoredFile = typeof files.$inferSelect;
export type NewStoredFile = typeof files.$inferInsert;
export type NewChunk = typeof chunks.$inferInsert;
export type NewGenerationError = typeof generationErrors.$inferInsert;
export type ProviderType = (typeof providerType.enumValues)[number];
export type GenerationErrorType = (typeof errorType.enumValues)[number];
