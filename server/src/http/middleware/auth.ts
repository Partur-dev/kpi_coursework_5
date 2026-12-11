// Автентифікація запитів: сесія з httpOnly-cookie (FR-02, NFR-10) і перевірка ролі (NFR-12)
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import { config } from '../../config.ts';
import { ForbiddenError } from '../../errors.ts';
import type { PublicUser } from '../../repositories/users.repository.ts';
import * as auth from '../../services/auth/auth.service.ts';

const SESSION_COOKIE = 'session';

/** Змінні запиту після requireAuth: поточний користувач і хеш його сесії */
export type AuthEnv = { Variables: { user: PublicUser; sessionHash: string } };

export const requireAuth = createMiddleware<AuthEnv>(async (c, next) => {
  const { user, sessionHash } = await auth.authenticate(getCookie(c, SESSION_COOKIE));
  c.set('user', user);
  c.set('sessionHash', sessionHash);
  await next();
});

/** Лише для адміністраторів; ставиться після requireAuth */
export const requireAdmin = createMiddleware<AuthEnv>(async (c, next) => {
  if (c.var.user.role !== 'admin') throw new ForbiddenError('Недостатньо прав');
  await next();
});

// HttpOnly — недоступна JS (захист від XSS); SameSite=Lax — не надсилається з чужих сайтів (CSRF);
// Secure — у production лише HTTPS (NFR-11)
export function setSessionCookie(c: Context, token: string, expiresAt: Date): void {
  setCookie(c, SESSION_COOKIE, token, { httpOnly: true, secure: config.isProduction, sameSite: 'Lax', path: '/', expires: expiresAt });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}
