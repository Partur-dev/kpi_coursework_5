// Маршрути /api/auth: реєстрація, вхід, вихід, профіль (FR-03..FR-07)
import { Hono } from 'hono';
import { z } from 'zod';
import * as auth from '../../services/auth/auth.service.ts';
import { clientIp } from '../client-ip.ts';
import { type AuthEnv, clearSessionCookie, requireAuth, setSessionCookie } from '../middleware/auth.ts';
import { json } from '../middleware/validate.ts';

// --- Правила полів (FR-03) ---
const email = z.string().trim().toLowerCase().pipe(z.email('Некоректний формат пошти'));
// 10–64 символи, щонайменше одна латинська літера, цифра і спецсимвол
const password = z
  .string()
  .min(10, 'Пароль має містити щонайменше 10 символів')
  .max(64, 'Пароль має містити не більше 64 символів')
  .regex(/[A-Za-z]/, 'Пароль має містити латинську літеру')
  .regex(/\d/, 'Пароль має містити цифру')
  .regex(/[^A-Za-z\d]/, 'Пароль має містити спецсимвол');
const name = z.string().trim().max(100);

const registerBody = z.object({
  email,
  password,
  name: name.optional(),
  acceptTerms: z.literal(true, 'Потрібно прийняти умови сервісу'),
});
const loginBody = z.object({ email, password: z.string().max(64) });
const profileBody = z
  .object({ name: name.optional(), email: email.optional(), currentPassword: z.string().max(64).optional(), newPassword: password.optional() })
  .refine((b) => (!b.newPassword && !b.email) || b.currentPassword, 'Вкажіть поточний пароль');

export const authRoutes = new Hono<AuthEnv>()
  // Після реєстрації клієнт переходить на сторінку входу — сесію тут не створюємо
  .post('/register', json(registerBody), async (c) => {
    const { acceptTerms: _, ...input } = c.req.valid('json');
    return c.json(await auth.register(input), 201);
  })

  .post('/login', json(loginBody), async (c) => {
    const { user, session } = await auth.login({ ...c.req.valid('json'), clientId: clientIp(c) });
    setSessionCookie(c, session.token, session.expiresAt);
    return c.json(user);
  })

  .post('/logout', requireAuth, async (c) => {
    await auth.logout(c.var.sessionHash);
    clearSessionCookie(c);
    return c.body(null, 204);
  })

  .get('/me', requireAuth, (c) => c.json(c.var.user))

  .patch('/me', requireAuth, json(profileBody), async (c) =>
    c.json(await auth.updateProfile({ user: c.var.user, sessionHash: c.var.sessionHash }, c.req.valid('json'))),
  );
