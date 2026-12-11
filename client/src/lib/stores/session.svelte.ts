// Поточний користувач. undefined — ще не перевірено, null — гість
import { api, ok } from '#lib/api/client.ts';
import type { User } from '#lib/api/types.ts';

export const session = $state<{ user: User | null | undefined; notice: string }>({ user: undefined, notice: '' });

// Перевірка сесії при відкритті застосунку (cookie httpOnly — дізнатися можна лише в сервера)
export async function loadSession() {
  if (session.user === undefined) session.user = await ok(api.auth.me.$get()).catch(() => null);
}

export async function login(email: string, password: string) {
  session.user = await ok(api.auth.login.$post({ json: { email, password } }));
  session.notice = '';
}

export async function logout() {
  await ok(api.auth.logout.$post()).catch(() => {});
  session.user = null;
}
