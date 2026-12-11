// Облік користувачів: реєстрація, вхід, сесії, профіль (FR-02..FR-07).
// Сесія — непрозорий випадковий токен; у БД зберігається лише його SHA-256, тому витік таблиці
// sessions не дає змоги увійти. Вихід видаляє сесію, тобто токен одразу стає недійсним (NFR-09).
import { createHash, randomBytes } from 'node:crypto';
import { transaction } from '../../db/index.ts';
import { ConflictError, ForbiddenError, TooManyRequestsError, UnauthorizedError, ValidationError } from '../../errors.ts';
import { isUniqueViolation } from '../../lib/sql.ts';
import * as sessionsRepo from '../../repositories/sessions.repository.ts';
import { type PublicUser, toPublicUser } from '../../repositories/users.repository.ts';
import * as usersRepo from '../../repositories/users.repository.ts';
import { LoginThrottle } from './login-throttle.ts';
import { hashPassword, verifyPassword } from './password.ts';

const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
const loginThrottle = new LoginThrottle({ maxFailures: 5, windowMs: 15 * 60_000, lockMs: 5 * 60_000 });

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export type NewSession = { token: string; expiresAt: Date };
export type AuthenticatedSession = { user: PublicUser; sessionHash: string };

export async function register(input: { email: string; name?: string; password: string }): Promise<PublicUser> {
  const created = await usersRepo.insertIfEmailFree({
    email: input.email,
    name: input.name ?? '',
    passwordHash: await hashPassword(input.password),
  });
  if (!created) throw new ConflictError('Користувач з такою поштою вже існує');
  return created;
}

/** Вхід (FR-04). clientId — IP клієнта: разом з поштою утворює ключ обмеження спроб. */
export async function login(input: { email: string; password: string; clientId: string }): Promise<{ user: PublicUser; session: NewSession }> {
  const throttleKey = `${input.clientId}|${input.email}`;
  const wait = loginThrottle.reserve(throttleKey);
  if (wait) throw new TooManyRequestsError(`Забагато невдалих спроб входу. Спробуйте через ${Math.ceil(wait / 60)} хв`, wait);

  let user: Awaited<ReturnType<typeof usersRepo.findByEmail>>;
  let valid = false;
  try {
    user = await usersRepo.findByEmail(input.email);
    valid = await verifyPassword(input.password, user?.passwordHash);
  } finally {
    loginThrottle.finish(throttleKey, valid); // і при винятку — щоб резерв не «застряг»
  }
  if (!user || !valid) throw new UnauthorizedError('Невірна пошта або пароль');
  if (user.isBlocked) throw new ForbiddenError('Обліковий запис заблоковано');

  await sessionsRepo.removeExpired(); // прибирання протухлих сесій при вході замість cron
  return { user: toPublicUser(user), session: await createSession(user.id) };
}

async function createSession(userId: number): Promise<NewSession> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await sessionsRepo.insert({ tokenHash: hashToken(token), userId, expiresAt });
  return { token, expiresAt };
}

/** Перевіряє токен сесії (FR-02, NFR-10). Блокування діє одразу: перевіряється на кожному запиті (FR-32). */
export async function authenticate(token: string | undefined): Promise<AuthenticatedSession> {
  if (!token) throw new UnauthorizedError('Потрібна авторизація');
  const sessionHash = hashToken(token);
  const user = await sessionsRepo.findActiveUser(sessionHash);
  if (!user) throw new UnauthorizedError('Сесія недійсна або завершилась');
  if (user.isBlocked) throw new ForbiddenError('Обліковий запис заблоковано');
  return { user, sessionHash };
}

export async function logout(sessionHash: string): Promise<void> {
  await sessionsRepo.remove(sessionHash);
}

export type ProfileUpdate = { name?: string; email?: string; currentPassword?: string; newPassword?: string };

/** Редагування профілю (FR-07). Зміна пошти чи пароля вимагає поточний пароль і завершує решту сесій. */
export async function updateProfile(session: AuthenticatedSession, input: ProfileUpdate): Promise<PublicUser> {
  const me = session.user;
  const emailChanged = !!input.email && input.email !== me.email;
  const credentialsChange = emailChanged || !!input.newPassword;

  const patch: Parameters<typeof usersRepo.update>[1] = {};
  if (input.name !== undefined) patch.name = input.name;
  if (credentialsChange) {
    if (!input.currentPassword) throw new ValidationError('Вкажіть поточний пароль');
    const stored = await usersRepo.findById(me.id);
    if (!(await verifyPassword(input.currentPassword, stored?.passwordHash))) throw new ValidationError('Поточний пароль невірний');
    if (input.newPassword) patch.passwordHash = await hashPassword(input.newPassword);
    if (emailChanged) patch.email = input.email;
  }
  if (Object.keys(patch).length === 0) return me;

  try {
    return await transaction(async (tx) => {
      const updated = await usersRepo.update(me.id, patch, tx);
      if (credentialsChange) await sessionsRepo.removeAllForUser(me.id, session.sessionHash, tx);
      return updated;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new ConflictError('Користувач з такою поштою вже існує');
    throw e;
  }
}
