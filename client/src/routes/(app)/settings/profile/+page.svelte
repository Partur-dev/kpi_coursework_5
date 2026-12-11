<!-- Профіль: ім'я, пошта, зміна пароля, вихід (FR-05..FR-07) -->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { api, errorText, ok } from '#lib/api/client.ts';
  import { logout, session } from '#lib/stores/session.svelte.ts';
  import { emailError, onlyErrors, PASSWORD_HINT, passwordError } from '#lib/validation.ts';

  const user = session.user!;
  const f = $state({ name: user.name, email: user.email, newPassword: '', confirm: '', currentPassword: '' });
  let errors = $state<Record<string, string>>({});
  let error = $state('');
  let saved = $state(false);
  let busy = $state(false);
  // поточний пароль потрібен лише для зміни пошти чи пароля
  const needCurrent = $derived(!!f.newPassword || f.email.trim().toLowerCase() !== session.user?.email);

  async function save(e: SubmitEvent) {
    e.preventDefault();
    saved = false;
    error = '';
    errors = onlyErrors({
      email: emailError(f.email),
      newPassword: !!f.newPassword && passwordError(f.newPassword),
      // підтвердження перевіряється лише разом з новим паролем: без нього поле приховане
      confirm: !!f.newPassword && f.newPassword !== f.confirm && 'Паролі не збігаються',
      currentPassword: needCurrent && !f.currentPassword && 'Вкажіть поточний пароль',
    });
    if (Object.keys(errors).length) return;
    busy = true;
    try {
      session.user = await ok(
        api.auth.me.$patch({
          json: {
            name: f.name,
            ...(f.email.trim().toLowerCase() !== session.user?.email && { email: f.email }),
            ...(f.newPassword && { newPassword: f.newPassword }),
            ...(needCurrent && { currentPassword: f.currentPassword }),
          },
        }),
      );
      Object.assign(f, { newPassword: '', confirm: '', currentPassword: '' });
      saved = true;
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }

  async function signOut() {
    await logout();
    goto('/login');
  }
</script>

<div class="page-head">
  <div>
    <h1>Профіль</h1>
    <p class="muted">Керування обліковим записом</p>
  </div>
</div>

<div class="who">
  <div class="avatar" aria-hidden="true">{(session.user?.name || session.user?.email || '?')[0].toUpperCase()}</div>
  <div>
    <b>{session.user?.name || 'Без імені'}</b>
    <div class="muted">{session.user?.email}</div>
  </div>
</div>

<form class="form" onsubmit={save} novalidate>
  <label class="field">Ім'я <input autocomplete="name" maxlength="100" bind:value={f.name} /></label>
  <label class="field">
    Пошта
    <input type="email" autocomplete="email" bind:value={f.email} aria-invalid={!!errors.email} />
    {#if errors.email}<small class="error">{errors.email}</small>{/if}
  </label>
  <label class="field">
    Новий пароль
    <input type="password" autocomplete="new-password" placeholder="Залиште порожнім, щоб не змінювати" bind:value={f.newPassword} aria-invalid={!!errors.newPassword} />
    <small class={errors.newPassword ? 'error' : 'muted'}>{errors.newPassword || PASSWORD_HINT}</small>
  </label>
  {#if f.newPassword}
    <label class="field">
      Підтвердження пароля
      <input type="password" autocomplete="new-password" bind:value={f.confirm} aria-invalid={!!errors.confirm} />
      {#if errors.confirm}<small class="error">{errors.confirm}</small>{/if}
    </label>
  {/if}
  {#if needCurrent}
    <label class="field">
      Поточний пароль
      <input type="password" autocomplete="current-password" bind:value={f.currentPassword} aria-invalid={!!errors.currentPassword} />
      <small class={errors.currentPassword ? 'error' : 'muted'}>{errors.currentPassword || 'Після зміни пошти чи пароля інші сесії буде завершено'}</small>
    </label>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  {#if saved}<p class="success">Зміни збережено</p>{/if}
  <div class="row">
    <button type="button" class="btn" onclick={signOut}>Вийти</button>
    <span class="spacer"></span>
    <button class="btn primary" disabled={busy}>Зберегти зміни</button>
  </div>
</form>

<style>
  .who {
    display: flex;
    align-items: center;
    gap: 1rem;
    margin-bottom: 1.5rem;
  }
  .avatar {
    width: 56px;
    height: 56px;
    border-radius: 50%;
    border: 1px solid var(--border);
    display: grid;
    place-items: center;
    font-size: 1.3rem;
    font-weight: 600;
    color: var(--muted);
  }
  form p {
    margin: 0;
  }
</style>
