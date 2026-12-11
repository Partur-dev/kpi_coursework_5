// Репозиторій підключень до MCP-серверів (FR-25)
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { type McpServer, mcpServers, type NewMcpServer } from '../db/schema.ts';

export function listByUser(userId: number): Promise<McpServer[]> {
  return db.select().from(mcpServers).where(eq(mcpServers.userId, userId)).orderBy(mcpServers.id);
}

export function listEnabledByUser(userId: number): Promise<McpServer[]> {
  return db
    .select()
    .from(mcpServers)
    .where(and(eq(mcpServers.userId, userId), eq(mcpServers.enabled, true)));
}

export async function findOwned(id: number, userId: number): Promise<McpServer | undefined> {
  const [server] = await db.select().from(mcpServers).where(and(eq(mcpServers.id, id), eq(mcpServers.userId, userId)));
  return server;
}

export async function insert(values: NewMcpServer): Promise<McpServer> {
  const [created] = await db.insert(mcpServers).values(values).returning();
  return created;
}

export async function update(id: number, patch: Partial<NewMcpServer>): Promise<McpServer> {
  const [updated] = await db.update(mcpServers).set(patch).where(eq(mcpServers.id, id)).returning();
  return updated;
}

export async function remove(id: number): Promise<void> {
  await db.delete(mcpServers).where(eq(mcpServers.id, id));
}
