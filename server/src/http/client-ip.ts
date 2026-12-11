// IP-адреса клієнта (для обмеження спроб входу)
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';
import { config } from '../config.ts';

/** За reverse proxy (TRUST_PROXY=1) усі з'єднання йдуть з адреси проксі — тоді IP клієнта береться
 *  з останнього запису X-Forwarded-For, який дописав саме наш проксі (попередні міг підробити клієнт). */
export function clientIp(c: Context): string {
  if (config.trustProxy) {
    const last = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim();
    if (last) return last;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown'; // лише app.request у тестах — без сокета
  }
}
