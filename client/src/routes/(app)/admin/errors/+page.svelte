<!-- Журнал помилок генерації з фільтрами і посторінковим переглядом (FR-34) -->
<script lang="ts">
  import { api, errorText, ok } from '#lib/api/client.ts';
  import type { ErrorLogPage, ErrorLogType } from '#lib/api/types.ts';
  import { formatDate } from '#lib/format.ts';

  const PAGE = 50;
  const errorTypes: Record<ErrorLogType, string> = {
    auth: 'Автентифікація',
    rate_limit: 'Ліміт запитів',
    timeout: 'Тайм-аут',
    network: 'Мережа',
    provider_error: 'Помилка провайдера',
    safety_block: 'Блокування безпеки',
    tool_error: 'Помилка інструмента',
  };

  const filters = $state({ provider: '', type: '' as ErrorLogType | '', from: '', to: '' });
  let offset = $state(0);
  let log = $state<ErrorLogPage>({ items: [], total: 0 });
  let error = $state('');

  // дати з полів — локальні; «по» включає весь день
  const iso = (d: string, end = false) => new Date(`${d}T${end ? '23:59:59.999' : '00:00'}`).toISOString();

  $effect(() => {
    const query = {
      limit: String(PAGE),
      offset: String(offset),
      ...(filters.provider.trim() && { provider: filters.provider.trim() }),
      ...(filters.type && { type: filters.type }),
      ...(filters.from && { from: iso(filters.from) }),
      ...(filters.to && { to: iso(filters.to, true) }),
    };
    const t = setTimeout(() => ok(api.admin.errors.$get({ query })).then((r) => ((log = r), (error = '')), (e) => (error = errorText(e))), 250);
    return () => clearTimeout(t);
  });

  // зміна фільтра повертає на першу сторінку
  const resetPage = () => (offset = 0);
</script>

<div class="page-head">
  <div>
    <h1>Журнал помилок</h1>
    <p class="muted">Помилки генерації: зовнішні API, ліміти, блокування безпеки, інструменти</p>
  </div>
</div>
{#if error}<p class="error" role="alert">{error}</p>{/if}
<div class="filters">
  <label class="field">Провайдер <input type="search" placeholder="Назва" bind:value={filters.provider} oninput={resetPage} /></label>
  <label class="field">
    Тип
    <select bind:value={filters.type} onchange={resetPage}>
      <option value="">Усі</option>
      {#each Object.entries(errorTypes) as [value, label]}<option {value}>{label}</option>{/each}
    </select>
  </label>
  <label class="field">З <input type="date" bind:value={filters.from} onchange={resetPage} /></label>
  <label class="field">По <input type="date" bind:value={filters.to} onchange={resetPage} /></label>
</div>
<div class="table-scroll">
  <table>
    <thead>
      <tr><th>Час</th><th>Користувач</th><th>Провайдер</th><th>Модель</th><th>Тип</th><th>Повідомлення</th></tr>
    </thead>
    <tbody>
      {#each log.items as e (e.id)}
        <tr>
          <td class="nowrap">{formatDate(e.createdAt)}</td>
          <td>{e.userEmail ?? 'видалений'}</td>
          <td>{e.providerName} <span class="muted">({e.providerType})</span></td>
          <td>{e.model}</td>
          <td class="nowrap">{errorTypes[e.errorType]}</td>
          <td class="msg">{e.message}</td>
        </tr>
      {:else}
        <tr><td colspan="6" class="muted">Записів немає</td></tr>
      {/each}
    </tbody>
  </table>
</div>
{#if log.total > PAGE}
  <div class="row pager">
    <button class="btn sm" disabled={offset === 0} onclick={() => (offset = Math.max(0, offset - PAGE))}>Попередні</button>
    <span class="muted">{offset + 1}–{Math.min(offset + PAGE, log.total)} з {log.total}</span>
    <button class="btn sm" disabled={offset + PAGE >= log.total} onclick={() => (offset += PAGE)}>Наступні</button>
  </div>
{/if}

<style>
  .filters {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
    gap: 0.75rem;
    margin-bottom: 1rem;
    font-size: 0.9rem;
  }
  .msg {
    max-width: 420px;
    overflow-wrap: anywhere;
  }
  .pager {
    margin-top: 1rem;
    justify-content: center;
  }
</style>
