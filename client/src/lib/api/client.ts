// Типізований клієнт API (hono/client): маршрути й типи відповідей беруться прямо з серверного AppType,
// тож розбіжність клієнта і сервера ловиться перевіркою типів (NFR-18).
// Це єдиний модуль, що знає про HTTP: компоненти й стори отримують або дані, або ApiError.
import { goto } from '$app/navigation';
import { type ClientResponse, hc } from 'hono/client';
import type { AppType } from 'cw-server/src/app.ts';
import { session } from '#lib/stores/session.svelte.ts';

// Базова адреса потрібна лише в браузері; при збиранні модуль імпортується без window
export const api = hc<AppType>(globalThis.location?.origin ?? 'http://localhost').api;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly data?: any,
  ) {
    super(message);
  }
}

// Тип тіла успішної відповіді (2xx) з об'єднання відповідей ендпоінта
export type Ok<T> = T extends ClientResponse<infer R, infer S, infer _> ? ([Extract<S, 200 | 201 | 202>] extends [never] ? never : R) : never;

// Помилки сервера завжди { error } з готовим українським текстом
export async function fail(res: Response): Promise<never> {
  const data = await res.json().catch(() => null);
  // сесія завершилась або акаунт заблоковано — повертаємо на вхід
  if (res.status === 401 && session.user) {
    session.user = null;
    goto('/login');
  }
  throw new ApiError(res.status, data?.error ?? `Помилка сервера (${res.status})`, data);
}

// fetch при обриві мережі кидає TypeError з англійським текстом браузера — замінюємо зрозумілим
export async function reach<T>(req: Promise<T>): Promise<T> {
  try {
    return await req;
  } catch {
    throw new ApiError(0, 'Сервер недоступний. Перевірте підключення');
  }
}

export async function ok<T extends ClientResponse<any, any, any>>(req: Promise<T>): Promise<Ok<T>> {
  const res = await reach(req);
  if (!res.ok) await fail(res as unknown as Response);
  return res.status === 204 ? (null as Ok<T>) : res.json();
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
