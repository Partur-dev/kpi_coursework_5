// Обмеження спроб входу (UC-02: «тимчасове блокування форми»).
// Ключ — IP + пошта: перебір паролів з однієї адреси блокується, а власник акаунта з іншої адреси може увійти.
// Лічильники в пам'яті процесу (один інстанс сервера); для кількох — Redis.

type Attempts = { failures: number; inflight: number; windowStart: number; lockedUntil: number };

export type ThrottleOptions = { maxFailures: number; windowMs: number; lockMs: number };

export class LoginThrottle {
  readonly #options: ThrottleOptions;
  readonly #attempts = new Map<string, Attempts>();

  constructor(options: ThrottleOptions) {
    this.#options = options;
  }

  /** Резервує спробу синхронно, до будь-якого await: інакше паралельні запити пройшли б перевірку
   *  всі разом, ще до того, як перший зарахував невдачу. Спроби «в польоті» рахуються в ліміт.
   *  Повертає 0 або скільки секунд треба зачекати. */
  reserve(key: string, now = Date.now()): number {
    const { maxFailures, windowMs, lockMs } = this.#options;
    let a = this.#attempts.get(key);
    if (a && a.lockedUntil > now) return Math.ceil((a.lockedUntil - now) / 1000);
    if (!a || (a.inflight === 0 && now - a.windowStart > windowMs)) a = { failures: 0, inflight: 0, windowStart: now, lockedUntil: 0 };
    if (a.failures + a.inflight >= maxFailures) return lockMs / 1000;
    a.inflight++;
    this.#attempts.set(key, a);
    this.#evictStale(now);
    return 0;
  }

  /** Завершує зарезервовану спробу; після maxFailures невдач ключ блокується на lockMs */
  finish(key: string, success: boolean, now = Date.now()): void {
    const a = this.#attempts.get(key);
    if (!a) return;
    a.inflight--;
    if (success) {
      a.failures = 0;
      if (!a.inflight) this.#attempts.delete(key);
    } else if (++a.failures >= this.#options.maxFailures) {
      Object.assign(a, { failures: 0, windowStart: now, lockedUntil: now + this.#options.lockMs });
    }
  }

  // захист від росту пам'яті при переборі з багатьох адрес
  #evictStale(now: number): void {
    if (this.#attempts.size <= 10_000) return;
    for (const [key, a] of this.#attempts)
      if (!a.inflight && a.lockedUntil < now && now - a.windowStart > this.#options.windowMs) this.#attempts.delete(key);
  }
}
