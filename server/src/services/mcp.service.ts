// Облік MCP-серверів (FR-25) та інструменти для моделі (FR-19).
// Заголовки (зазвичай Authorization) шифруються так само, як API-ключі провайдерів.
import * as mcpClient from '../adapters/mcp-client.ts';
import type { McpServer } from '../db/schema.ts';
import { NotFoundError, UpstreamError, ValidationError } from '../errors.ts';
import { decrypt, encrypt } from '../lib/crypto.ts';
import { TtlCache } from '../lib/ttl-cache.ts';
import * as serversRepo from '../repositories/mcp-servers.repository.ts';

/** Інструмент разом із сервером, якому він належить */
export type McpTool = mcpClient.McpToolInfo & { serverId: number };
/** Сервер для клієнта: значення заголовків не повертаються, лише їхні назви */
export type McpServerView = Omit<McpServer, 'headers' | 'userId'> & { headerNames: string[] };
export type McpServerInput = { name: string; url: string; headers?: Record<string, string>; enabled?: boolean };
export type ToolResult = { content: string; isError: boolean };

const MAX_RESULT_CHARS = 50_000; // обрізаємо великі результати, щоб не переповнити контекст моделі

const headersOf = (s: McpServer): Record<string, string> => (s.headers ? JSON.parse(decrypt(s.headers)) : {});
const encryptHeaders = (h: Record<string, string> | undefined) => (h && Object.keys(h).length ? encrypt(JSON.stringify(h)) : '');
const connectionOf = (s: McpServer): mcpClient.McpConnection => ({ url: s.url, headers: headersOf(s) });
const toView = (s: McpServer): McpServerView => {
  const { headers: _, userId: __, ...rest } = s;
  return { ...rest, headerNames: Object.keys(headersOf(s)) };
};

async function getOwned(userId: number, id: number): Promise<McpServer> {
  const server = await serversRepo.findOwned(id, userId);
  if (!server) throw new NotFoundError('MCP-сервер не знайдено');
  return server;
}

export async function list(userId: number): Promise<McpServerView[]> {
  return (await serversRepo.listByUser(userId)).map(toView);
}

export async function create(userId: number, input: McpServerInput): Promise<McpServerView> {
  const { headers, ...rest } = input;
  return toView(await serversRepo.insert({ ...rest, userId, headers: encryptHeaders(headers) }));
}

export async function update(userId: number, id: number, input: Partial<McpServerInput>): Promise<McpServerView> {
  const server = await getOwned(userId, id);
  const { headers, ...rest } = input;
  // як і з ключами провайдерів: нова адреса + старі секретні заголовки = витік на чужий сервер
  if (rest.url && rest.url !== server.url && server.headers && headers === undefined)
    throw new ValidationError('При зміні адреси вкажіть заголовки заново');
  const patch = { ...rest, ...(headers !== undefined && { headers: encryptHeaders(headers) }) };
  if (Object.keys(patch).length === 0) throw new ValidationError('Немає змін');
  return toView(await serversRepo.update(server.id, patch));
}

export async function remove(userId: number, id: number): Promise<void> {
  const server = await getOwned(userId, id);
  await serversRepo.remove(server.id);
  toolCache.delete(server.id);
}

// --- Інструменти ---
const toolCache = new TtlCache<number, McpTool[]>(5 * 60_000);

function toolsOf(server: McpServer, refresh = false): Promise<McpTool[]> {
  return toolCache.getOrLoad(
    server.id,
    server.updatedAt.getTime(),
    async () => (await mcpClient.listTools(connectionOf(server))).map((t) => ({ ...t, serverId: server.id })),
    refresh,
  );
}

/** Перевірка підключення: актуальний список інструментів сервера (оминає кеш) */
export async function checkTools(userId: number, id: number): Promise<McpTool[]> {
  const server = await getOwned(userId, id);
  try {
    return await toolsOf(server, true);
  } catch (e) {
    console.warn(`MCP ${server.name}:`, (e as Error).message);
    throw new UpstreamError('Не вдалося підключитися до MCP-сервера');
  }
}

/** Усі інструменти увімкнених серверів користувача. Недоступний сервер пропускається,
 *  щоб не зривати генерацію відповіді. */
export async function toolsForUser(userId: number): Promise<McpTool[]> {
  const servers = await serversRepo.listEnabledByUser(userId);
  const results = await Promise.allSettled(servers.map((s) => toolsOf(s)));
  return results.flatMap((r, i) => {
    if (r.status === 'fulfilled') return r.value;
    console.warn(`MCP-сервер «${servers[i].name}» недоступний:`, r.reason?.message);
    return [];
  });
}

/** Виконує підтверджений виклик інструмента. Помилки повертаються як результат (isError),
 *  щоб модель могла на них зреагувати. */
export async function callTool(userId: number, serverId: number, name: string, args: unknown): Promise<ToolResult> {
  const server = await serversRepo.findOwned(serverId, userId);
  if (!server?.enabled) return { content: 'Інструмент недоступний: MCP-сервер видалено або вимкнено', isError: true };
  try {
    const result = await mcpClient.callTool(connectionOf(server), name, args);
    return { content: (result.text || '(порожній результат)').slice(0, MAX_RESULT_CHARS), isError: result.isError };
  } catch (e) {
    // деталі лише в лог: текст помилки може містити тіло відповіді довільного сервера
    console.warn(`MCP ${server.name}/${name}:`, (e as Error).message);
    return { content: 'Помилка виклику інструмента: MCP-сервер не відповів коректно', isError: true };
  }
}
