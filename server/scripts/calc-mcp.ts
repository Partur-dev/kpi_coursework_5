// Демонстраційний MCP-сервер (pnpm mcp:calc): інструмент add на http://127.0.0.1:3100/mcp.
// Додається в «Інтеграції → MCP-сервери» для ручної перевірки викликів інструментів (FR-19, FR-25).
import { serve } from '@hono/node-server';
import { McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { z } from 'zod';

serve({ port: 3100, hostname: '127.0.0.1', fetch: async (req) => {
  const s = new McpServer({ name: 'calc', version: '1.0.0' });
  s.registerTool('add', { description: 'Adds two numbers and returns the sum', inputSchema: z.object({ a: z.number(), b: z.number() }) }, async ({ a, b }) => ({ content: [{ type: 'text', text: String(a + b) }] }));
  const t = new WebStandardStreamableHTTPServerTransport();
  await s.connect(t);
  return t.handleRequest(req);
} }, () => console.log('MCP calc: http://127.0.0.1:3100/mcp'));
