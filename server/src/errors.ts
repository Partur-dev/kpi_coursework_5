// Помилки предметної області. Сервіси кидають їх, нічого не знаючи про HTTP;
// у статус-коди їх перетворює лише HTTP-шар (http/error-handler.ts).
// Текст помилки — готове повідомлення українською для показу користувачу.

export class AppError extends Error {
  override name = this.constructor.name;
}

/** Некоректні вхідні дані або дія, неможлива з такими даними */
export class ValidationError extends AppError {}

/** Немає дійсної сесії або невірні облікові дані */
export class UnauthorizedError extends AppError {}

/** Дія заборонена для цього користувача */
export class ForbiddenError extends AppError {}

/** Об'єкт не існує або належить іншому користувачу (не розрізняємо, щоб не розкривати чужі id) */
export class NotFoundError extends AppError {}

/** Дія суперечить поточному стану: дублікат, генерація вже триває тощо */
export class ConflictError extends AppError {}

/** Перевищено ліміт спроб; retryAfterSeconds — скільки чекати */
export class TooManyRequestsError extends AppError {
  readonly retryAfterSeconds: number;

  constructor(message: string, retryAfterSeconds: number) {
    super(message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Зовнішній сервіс (провайдер моделей, MCP-сервер) недоступний або відповів некоректно */
export class UpstreamError extends AppError {}
