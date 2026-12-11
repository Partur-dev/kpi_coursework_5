import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    sveltekit({
      // SPA: SSR не потрібен (усі дані за сесією користувача), сервер віддає index.html на будь-який шлях поза /api
      adapter: adapter({ pages: 'dist', fallback: 'index.html' }),
      // CSP — другий рубіж проти XSS і витоку даних через зовнішні ресурси у відповідях моделі.
      // SvelteKit сам додає хеш свого вбудованого скрипта запуску і записує політику в <meta> сторінки.
      csp: {
        mode: 'hash',
        directives: {
          'default-src': ['self'],
          'script-src': ['self'],
          'img-src': ['self', 'data:'],
          'style-src': ['self', 'unsafe-inline'],
          'connect-src': ['self'],
          'object-src': ['none'],
          'base-uri': ['self'],
          'form-action': ['self'],
        },
      },
    }),
  ],
  // /api проксується на сервер: клієнт і API на одному origin — cookie сесії й перевірка Origin (CSRF) працюють без CORS.
  // API_URL — якщо сервер запущено не на типовому порту 3000.
  server: { proxy: { '/api': process.env.API_URL ?? 'http://localhost:3000' } },
});
