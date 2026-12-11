// Точка входу сервера: відновлення стану після перезапуску і запуск HTTP-сервера
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import { app } from './app.ts';
import { config } from './config.ts';
import { recoverInterrupted } from './services/chat/chat.service.ts';
import { resumeIndexing } from './services/rag/indexer.ts';

await recoverInterrupted();
await resumeIndexing();

// /api — API; решта — зібраний клієнт (SPA), тож у production клієнт і API на одному origin.
// CSP клієнта задана в його збірці (client/vite.config.ts): SvelteKit додає в <meta> хеш свого скрипта запуску.
const root = config.clientDist;
const server = new Hono()
  .use('*', secureHeaders({ xFrameOptions: 'DENY' }))
  .route('/', app)
  .all('/api/*', (c) => c.json({ error: 'Не знайдено' }, 404))
  .use('*', serveStatic({ root }))
  // будь-який інший шлях (/c/5, /settings/profile) — маршрут клієнта, його розбирає SvelteKit у браузері
  .get('*', serveStatic({ root, path: 'index.html' }));

serve({ fetch: server.fetch, port: config.port }, () => console.log(`http://localhost:${config.port} (API: /api)`));
