// MCP Client: підключення до MCP-сервера через Streamable HTTP, список і виклик інструментів (FR-19, FR-25)
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

export type McpConnection = { url: string; headers: Record<string, string> };
export type McpToolInfo = { name: string; description: string; inputSchema: Record<string, unknown> };
export type McpToolResult = { text: string; isError: boolean };

// Нове з'єднання на кожну операцію — пул з'єднань, якщо інструменти викликатимуть часто
async function withClient<T>(connection: McpConnection, work: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ name: 'ai-chat-aggregator', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(connection.url), { requestInit: { headers: connection.headers } });
  await client.connect(transport);
  try {
    return await work(client);
  } finally {
    await client.close().catch(() => {});
  }
}

export async function listTools(connection: McpConnection): Promise<McpToolInfo[]> {
  const { tools } = await withClient(connection, (c) => c.listTools());
  return tools.map((t) => ({ name: t.name, description: t.description ?? '', inputSchema: t.inputSchema }));
}

/** Виклик інструмента; нетекстові частини результату позначаються як [тип] */
export async function callTool(connection: McpConnection, name: string, args: unknown): Promise<McpToolResult> {
  const result = await withClient(connection, (c) => c.callTool({ name, arguments: (args ?? {}) as Record<string, unknown> }));
  const text = (result.content as { type: string; text?: string }[] | undefined)
    ?.map((part) => (part.type === 'text' ? part.text : `[${part.type}]`))
    .join('\n');
  return { text: text ?? '', isError: !!result.isError };
}
