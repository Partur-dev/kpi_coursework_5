<!-- Користувачі: пошук, блокування і видалення облікових записів (FR-31..FR-33) -->
<script lang="ts">
  import { Ban, LockOpen, Trash2 } from '@lucide/svelte';
  import { api, errorText, ok } from '#lib/api/client.ts';
  import type { AdminUser } from '#lib/api/types.ts';
  import { formatDate } from '#lib/format.ts';
  import { session } from '#lib/stores/session.svelte.ts';

  let q = $state('');
  let users = $state<AdminUser[]>([]);
  let error = $state('');

  $effect(() => {
    const query = q.trim() ? { q: q.trim() } : {};
    const t = setTimeout(() => ok(api.admin.users.$get({ query })).then((r) => ((users = r), (error = '')), (e) => (error = errorText(e))), 250);
    return () => clearTimeout(t);
  });

  async function toggleBlock(u: AdminUser) {
    if (!u.isBlocked && !confirm(`Заблокувати ${u.email}? Усі його сесії буде завершено.`)) return;
    try {
      await ok(api.admin.users[':id'].$patch({ param: { id: String(u.id) }, json: { isBlocked: !u.isBlocked } }));
      u.isBlocked = !u.isBlocked;
    } catch (e) {
      error = errorText(e);
    }
  }

  async function remove(u: AdminUser) {
    if (!confirm(`Видалити обліковий запис ${u.email} разом з усіма діалогами, провайдерами і файлами? Цю дію не можна скасувати.`)) return;
    try {
      await ok(api.admin.users[':id'].$delete({ param: { id: String(u.id) } }));
      users = users.filter((x) => x.id !== u.id);
    } catch (e) {
      error = errorText(e);
    }
  }
</script>

<div class="page-head">
  <div>
    <h1>Користувачі</h1>
    <p class="muted">Зареєстровані облікові записи</p>
  </div>
</div>
{#if error}<p class="error" role="alert">{error}</p>{/if}
<input type="search" class="search" placeholder="Пошук за поштою чи ім'ям" aria-label="Пошук користувачів" bind:value={q} />
<div class="table-scroll">
  <table>
    <thead>
      <tr><th>Користувач</th><th>Діалогів</th><th>Зареєстровано</th><th>Активність</th><th>Статус</th><th></th></tr>
    </thead>
    <tbody>
      {#each users as u (u.id)}
        <tr>
          <td>{u.name || '—'}<div class="muted nowrap">{u.email}</div></td>
          <td>{u.conversations}</td>
          <td class="nowrap">{formatDate(u.createdAt)}</td>
          <td class="nowrap">{formatDate(u.lastActivity)}</td>
          <td>
            {#if u.role === 'admin'}<span class="badge">Адміністратор</span>
            {:else}<span class="badge" class:red={u.isBlocked} class:green={!u.isBlocked}>{u.isBlocked ? 'Заблоковано' : 'Активний'}</span>{/if}
          </td>
          <td class="nowrap">
            {#if u.role !== 'admin' && u.id !== session.user?.id}
              {@const label = u.isBlocked ? 'Розблокувати' : 'Заблокувати'}
              <button class="btn ghost icon" aria-label="{label} {u.email}" title={label} onclick={() => toggleBlock(u)}>
                {#if u.isBlocked}<LockOpen size={16} />{:else}<Ban size={16} />{/if}
              </button>
              <button class="btn ghost icon danger" aria-label="Видалити {u.email}" title="Видалити" onclick={() => remove(u)}><Trash2 size={16} /></button>
            {/if}
          </td>
        </tr>
      {:else}
        <tr><td colspan="6" class="muted">{q ? 'Нічого не знайдено' : 'Користувачів немає'}</td></tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  .search {
    max-width: 360px;
    margin-bottom: 1rem;
  }
</style>
