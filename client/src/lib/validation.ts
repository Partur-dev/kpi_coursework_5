// Ті самі правила, що й на сервері (FR-03) — щоб підсвітити поле ще до відправки
export function passwordError(p: string): string {
  if (p.length < 10) return 'Пароль має містити щонайменше 10 символів';
  if (p.length > 64) return 'Пароль має містити не більше 64 символів';
  if (!/[A-Za-z]/.test(p)) return 'Пароль має містити латинську літеру';
  if (!/\d/.test(p)) return 'Пароль має містити цифру';
  if (!/[^A-Za-z\d]/.test(p)) return 'Пароль має містити спецсимвол';
  return '';
}

export const emailError = (e: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim()) ? '' : 'Некоректний формат пошти');

// Лишає лише поля з помилками: { email: '', password: 'Пароль…' } → { password: 'Пароль…' }
export const onlyErrors = (checks: Record<string, string | false>) =>
  Object.fromEntries(Object.entries(checks).filter(([, v]) => v)) as Record<string, string>;

export const PASSWORD_HINT = '10–64 символи: латинська літера, цифра і спецсимвол';
