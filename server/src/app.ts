// HTTP-застосунок: спільні middleware, маршрути API і обробка помилок.
// Шари сервера: http (маршрути) → services (бізнес-логіка) → repositories / adapters → db.
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';
import { logger } from 'hono/logger';
import { errorHandler } from './http/error-handler.ts';
import { adminRoutes } from './http/routes/admin.routes.ts';
import { authRoutes } from './http/routes/auth.routes.ts';
import { conversationRoutes } from './http/routes/conversations.routes.ts';
import { fileRoutes } from './http/routes/files.routes.ts';
import { mcpServerRoutes } from './http/routes/mcp-servers.routes.ts';
import { modelRoutes, providerRoutes } from './http/routes/providers.routes.ts';

// JSON-тіла обмежуються до розбору (захист пам'яті сервера); файли мають власний ліміт у files.routes.ts
const jsonLimit = bodyLimit({ maxSize: 1024 * 1024, onError: (c) => c.json({ error: 'Завеликий запит' }, 413) });

export const app = new Hono()
  .basePath('/api')
  .use(logger())
  .use(csrf()) // відхиляє form/multipart-запити з чужого Origin
  .use((c, next) => (c.req.header('content-type')?.startsWith('multipart/form-data') ? next() : jsonLimit(c, next)))
  .route('/auth', authRoutes)
  .route('/providers', providerRoutes)
  .route('/models', modelRoutes)
  .route('/conversations', conversationRoutes)
  .route('/conversations', fileRoutes)
  .route('/mcp-servers', mcpServerRoutes)
  .route('/admin', adminRoutes);

app.onError(errorHandler);
app.notFound((c) => c.json({ error: 'Не знайдено' }, 404));

// Тип API для типізованого клієнта (hono/client) у Svelte-застосунку
export type AppType = typeof app;
