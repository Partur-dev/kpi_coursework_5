<!-- Реєстрація з перевіркою полів і підсвіткою помилок (FR-03, UC-01) -->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { ApiError, api, errorText, ok } from '#lib/api/client.ts';
  import { session } from '#lib/stores/session.svelte.ts';
  import { emailError, onlyErrors, PASSWORD_HINT, passwordError } from '#lib/validation.ts';

  const f = $state({ name: '', email: '', password: '', confirm: '', terms: false });
  let errors = $state<Record<string, string>>({});
  let error = $state('');
  let busy = $state(false);

  function validate() {
    errors = onlyErrors({
      email: emailError(f.email),
      password: passwordError(f.password),
      confirm: f.confirm !== f.password && 'Паролі не збігаються',
      terms: !f.terms && 'Потрібно прийняти умови сервісу',
    });
    return Object.keys(errors).length === 0;
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    if (!validate()) return;
    busy = true;
    try {
      await ok(api.auth.register.$post({ json: { name: f.name, email: f.email, password: f.password, acceptTerms: true } }));
      session.notice = 'Обліковий запис створено. Увійдіть.';
      goto('/login');
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) errors = { email: err.message };
      else error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

<main class="register">
  <form class="form" onsubmit={submit} novalidate>
    <h1>Реєстрація</h1>
    <label class="field">Ім'я <input autocomplete="name" maxlength="100" bind:value={f.name} /></label>
    <label class="field">
      Пошта
      <input type="email" autocomplete="email" bind:value={f.email} aria-invalid={!!errors.email} />
      {#if errors.email}<small class="error">{errors.email}</small>{/if}
    </label>
    <label class="field">
      Пароль
      <input type="password" autocomplete="new-password" bind:value={f.password} aria-invalid={!!errors.password} />
      <small class={errors.password ? 'error' : 'muted'}>{errors.password || PASSWORD_HINT}</small>
    </label>
    <label class="field">
      Підтвердження пароля
      <input type="password" autocomplete="new-password" bind:value={f.confirm} aria-invalid={!!errors.confirm} />
      {#if errors.confirm}<small class="error">{errors.confirm}</small>{/if}
    </label>
    <label class="check">
      <input type="checkbox" bind:checked={f.terms} aria-invalid={!!errors.terms} />
      <span class:error={errors.terms}>Я приймаю умови використання сервісу</span>
    </label>
    {#if errors.terms}<small class="error">{errors.terms}</small>{/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <button class="btn primary" disabled={busy}>Зареєструватися</button>
    <a class="muted" href="/login">Вже маєте обліковий запис? Увійти</a>
  </form>
</main>

<style>
  .register {
    display: grid;
    place-items: center;
    min-height: 100dvh;
    padding: 1.5rem;
  }
  form {
    width: min(380px, 100%);
  }
  a {
    text-align: center;
  }
</style>
