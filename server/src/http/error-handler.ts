// Перетворення помилок на HTTP-відповіді. Єдине місце, де доменні помилки отримують статус-коди;
// формат відповіді завжди { error } з готовим повідомленням (ТЗ 4.5.2).
import type { ErrorHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { HTTPException } from 'hono/http-exception';
import {
  type AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
  UpstreamError,
  ValidationError,
} from '../errors.ts';

const STATUS_BY_ERROR: [new (...args: never[]) => AppError, ContentfulStatusCode][] = [
  [ValidationError, 400],
  [UnauthorizedError, 401],
  [ForbiddenError, 403],
  [NotFoundError, 404],
  [ConflictError, 409],
  [TooManyRequestsError, 429],
  [UpstreamError, 502],
];

export const errorHandler: ErrorHandler = (err, c) => {
  if (err instanceof TooManyRequestsError) {
    c.header('Retry-After', String(err.retryAfterSeconds));
    return c.json({ error: err.message, retryAfter: err.retryAfterSeconds }, 429);
  }
  const status = STATUS_BY_ERROR.find(([type]) => err instanceof type)?.[1];
  if (status) return c.json({ error: err.message }, status);
  // помилки middleware Hono (напр. bodyLimit, csrf)
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: 'Внутрішня помилка сервера' }, 500);
};
