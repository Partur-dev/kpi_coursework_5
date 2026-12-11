<!-- Додавання й налаштування MCP-сервера (FR-25) -->
<script lang="ts">
  import { api, errorText, ok } from '#lib/api/client.ts';
  import type { McpServer } from '#lib/api/types.ts';

  let { server, onclose }: { server?: McpServer; onclose: (changed: boolean) => void } = $props();

  // форма відкривається для одного запису і заповнюється його значеннями один раз
  // svelte-ignore state_referenced_locally
  const s = server;
  const f = $state({ name: s?.name ?? '', url: s?.url ?? '', headers: '', enabled: s?.enabled ?? true });
  let error = $state('');
  let busy = $state(false);

  // «Назва: значення» на рядок
  const parseHeaders = (text: string) =>
    Object.fromEntries(
      text
        .split('\n')
        .filter((l) => l.includes(':'))
        .map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]),
    );

  async function run(action: () => Promise<unknown>) {
    busy = true;
    error = '';
    try {
      await action();
      onclose(true);
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = false;
    }
  }

  function save(e: SubmitEvent) {
    e.preventDefault();
    // порожні заголовки при редагуванні — залишити збережені
    const body = { name: f.name, url: f.url.trim(), enabled: f.enabled, ...(f.headers.trim() && { headers: parseHeaders(f.headers) }) };
    run(() => (s ? ok(api['mcp-servers'][':id'].$patch({ param: { id: String(s.id) }, json: body })) : ok(api['mcp-servers'].$post({ json: body }))));
  }

  function remove() {
    if (s && confirm(`Видалити MCP-сервер «${s.name}»?`)) run(() => ok(api['mcp-servers'][':id'].$delete({ param: { id: String(s.id) } })));
  }
</script>

<form class="card form" onsubmit={save}>
  <h2>{s ? `Налаштування «${s.name}»` : 'Новий MCP-сервер'}</h2>
  <label class="field">Назва <input required maxlength="100" bind:value={f.name} /></label>
  <label class="field">
    URL (Streamable HTTP)
    <input type="url" required placeholder="https://example.com/mcp" bind:value={f.url} />
  </label>
  <label class="field">
    Заголовки
    <textarea rows="2" placeholder={s?.headerNames.length ? `Збережено: ${s.headerNames.join(', ')}. Порожньо — не змінювати` : 'Authorization: Bearer …'} bind:value={f.headers}></textarea>
    <small class="muted">«Назва: значення», по одному на рядок. Значення зберігаються зашифрованими і не показуються</small>
  </label>
  <label class="check"><input type="checkbox" bind:checked={f.enabled} /> Увімкнено</label>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <div class="row">
    {#if s}<button type="button" class="btn danger" disabled={busy} onclick={remove}>Видалити</button>{/if}
    <span class="spacer"></span>
    <button type="button" class="btn" onclick={() => onclose(false)}>Скасувати</button>
    <button class="btn primary" disabled={busy}>Зберегти</button>
  </div>
</form>

<style>
  p {
    margin: 0;
  }
</style>
