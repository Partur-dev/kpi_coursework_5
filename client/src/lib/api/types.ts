// Типи сутностей у тому вигляді, в якому їх повертає API (виводяться з AppType сервера)
import type { Ok } from './client.ts';
import type { api } from './client.ts';

type Body<F extends (...a: any) => any> = Ok<Awaited<ReturnType<F>>>;

export type User = Body<typeof api.auth.me.$get>;
export type ConversationItem = Body<typeof api.conversations.$get>[number];
export type Conversation = Body<(typeof api.conversations)[':id']['$get']>;
export type Message = Conversation['messages'][number];
export type ToolCall = NonNullable<Message['toolCalls']>[number];
export type GenerationSettings = Conversation['settings'];
export type ModelGroup = Body<typeof api.models.$get>[number];
export type Provider = Body<typeof api.providers.$get>[number];
export type McpServer = Body<(typeof api)['mcp-servers']['$get']>[number];
export type FileItem = Body<(typeof api.conversations)[':id']['files']['$get']>[number];
export type AdminUser = Body<typeof api.admin.users.$get>[number];
export type ErrorLogPage = Body<typeof api.admin.errors.$get>;
export type ErrorLogType = ErrorLogPage['items'][number]['errorType'];

// Джерело відповіді з бази знань (подія SSE `sources`, FR-29)
export type Source = { fileName: string; fragment: number; score: number };
