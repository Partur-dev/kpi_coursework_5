<!-- Інтеграції: провайдери моделей (FR-23, FR-24) і MCP-сервери (FR-25) — ТЗ рис. 4.4 -->
<script lang="ts">
  import { api, errorText, ok } from '#lib/api/client.ts';
  import type { McpServer, Provider } from '#lib/api/types.ts';
  import McpServerForm from '#lib/components/settings/McpServerForm.svelte';
  import ProviderForm from '#lib/components/settings/ProviderForm.svelte';
  import { chats, loadModels } from '#lib/stores/chats.svelte.ts';

  let providers = $state<Provider[]>([]);
  let servers = $state<McpServer[]>([]);
  let status = $state<Record<number, string>>({}); // результат перевірки MCP-сервера
  let error = $state('');
  // відкрита форма: провайдер чи сервер, id (null — новий)
  let editing = $state<{ kind: 'provider' | 'mcp'; id: number | null } | null>(null);

  const modelsOf = (id: number) => chats.models.find((g) => g.providerId === id);
  const isEditing = (kind: 'provider' | 'mcp', id: number | null) => editing?.kind === kind && editing.id === id;

  async function load() {
    try {
      [providers, servers] = await Promise.all([ok(api.providers.$get()), ok(api['mcp-servers'].$get())]);
      error = '';
      loadModels().catch(() => {});
      for (const s of servers) if (s.enabled) check(s);
    } catch (e) {
      error = errorText(e);
    }
  }
  load();

  async function check(s: McpServer) {
    status[s.id] = 'Перевірка…';
    try {
      const tools = await ok(api['mcp-servers'][':id'].tools.$get({ param: { id: String(s.id) } }));
      status[s.id] = `Підключено · інструментів: ${tools.length}`;
    } catch (e) {
      status[s.id] = errorText(e);
    }
  }

  function close(changed: boolean) {
    editing = null;
    if (changed) load();
  }
</script>

<div class="page-head">
  <div>
    <h1>Інтеграції</h1>
    <p class="muted">Провайдери моделей і MCP-сервери</p>
  </div>
  <button class="btn primary" onclick={() => (editing = { kind: 'provider', id: null })}>Додати провайдера</button>
</div>
{#if error}<p class="error">{error}</p>{/if}

<section>
  <h2>Провайдери моделей</h2>
  {#if isEditing('provider', null)}<ProviderForm onclose={close} />{/if}
  {#each providers as p (p.id)}
    {#if isEditing('provider', p.id)}
      <ProviderForm provider={p} onclose={close} />
    {:else}
      {@const m = modelsOf(p.id)}
      <div class="card item">
        <div>
          <b>{p.name}</b>
          <div class="muted small">
            {p.type === 'anthropic' ? 'Anthropic' : 'OpenAI-сумісний'} · {p.baseUrl}
            {#if m}· {#if m.error}<span class="error">{m.error}</span>{:else}моделей: {m.models.length}{/if}{/if}
          </div>
        </div>
        <button class="btn" onclick={() => (editing = { kind: 'provider', id: p.id })}>Налаштувати</button>
      </div>
    {/if}
  {:else}
    {#if !editing}<p class="muted">Провайдерів ще немає. Додайте хоча б одного, щоб почати діалог.</p>{/if}
  {/each}
</section>

<section>
  <div class="row">
    <h2>MCP-сервери</h2>
    <span class="spacer"></span>
    <button class="btn" onclick={() => (editing = { kind: 'mcp', id: null })}>Додати сервер</button>
  </div>
  {#if isEditing('mcp', null)}<McpServerForm onclose={close} />{/if}
  {#each servers as s (s.id)}
    {#if isEditing('mcp', s.id)}
      <McpServerForm server={s} onclose={close} />
    {:else}
      <div class="card item">
        <div>
          <b>{s.name}</b>
          <div class="muted small">{s.enabled ? (status[s.id] ?? 'Увімкнено') : 'Вимкнено'} · {s.url}</div>
        </div>
        <div class="row">
          {#if s.enabled}<button class="btn" onclick={() => check(s)}>Перевірити</button>{/if}
          <button class="btn" onclick={() => (editing = { kind: 'mcp', id: s.id })}>Налаштувати</button>
        </div>
      </div>
    {/if}
  {:else}
    {#if !editing}<p class="muted">Інструменти з MCP-серверів модель зможе викликати після вашого підтвердження.</p>{/if}
  {/each}
</section>

<style>
  section {
    display: grid;
    gap: 0.75rem;
    margin-bottom: 2rem;
  }
  .item {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
  }
  .item > div:first-child {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .small {
    font-size: 0.875rem;
  }
</style>
