<!-- Додавання й налаштування провайдера моделей (FR-23, FR-24) -->
<script lang="ts">
  import { api, errorText, ok } from '#lib/api/client.ts';
  import type { Provider } from '#lib/api/types.ts';
  import { loadModels } from '#lib/stores/chats.svelte.ts';

  let { provider, onclose }: { provider?: Provider; onclose: (changed: boolean) => void } = $props();

  const DEFAULT_URL = { openai: 'https://api.openai.com/v1', anthropic: 'https://api.anthropic.com' };
  // форма відкривається для одного запису і заповнюється його значеннями один раз
  // svelte-ignore state_referenced_locally
  const p = provider;
  const f = $state({
    name: p?.name ?? '',
    type: p?.type ?? ('openai' as 'openai' | 'anthropic'),
    baseUrl: p && p.baseUrl !== DEFAULT_URL[p.type] ? p.baseUrl : '',
    apiKey: '',
    models: p?.models.join('\n') ?? '',
  });
  let error = $state('');
  let busy = $state(false);

  async function run(action: () => Promise<unknown>) {
    busy = true;
    error = '';
    try {
      await action();
      await loadModels(true);
      onclose(true);
    } catch (e) {
      error = errorText(e);
    } finally {
      busy = false;
    }
  }

  function save(e: SubmitEvent) {
    e.preventDefault();
    const baseUrl = f.baseUrl.trim() || DEFAULT_URL[f.type];
    const models = f.models.split(/[\n,]/).map((l) => l.trim()).filter(Boolean);
    const apiKey = f.apiKey.trim() ? { apiKey: f.apiKey } : {};
    run(() => {
      if (!p) return ok(api.providers.$post({ json: { name: f.name, type: f.type, baseUrl, models, apiKey: f.apiKey } }));
      // адреса й тип надсилаються лише при зміні: тоді сервер вимагає ключ заново
      const changed = { ...(baseUrl !== p.baseUrl && { baseUrl }), ...(f.type !== p.type && { type: f.type }) };
      return ok(api.providers[':id'].$patch({ param: { id: String(p.id) }, json: { name: f.name, models, ...apiKey, ...changed } }));
    });
  }

  function remove() {
    if (!p || !confirm(`Видалити провайдера «${p.name}»? Діалоги з його моделями залишаться, але для них доведеться обрати іншу модель.`)) return;
    run(() => ok(api.providers[':id'].$delete({ param: { id: String(p.id) } })));
  }
</script>

<form class="card form" onsubmit={save}>
  <h2>{p ? `Налаштування «${p.name}»` : 'Новий провайдер'}</h2>
  <label class="field">Назва <input required maxlength="100" placeholder="Напр. OpenRouter" bind:value={f.name} /></label>
  <label class="field">
    Тип API
    <select bind:value={f.type}>
      <option value="openai">OpenAI-сумісний (OpenAI, OpenRouter, Ollama, LM Studio…)</option>
      <option value="anthropic">Anthropic-сумісний</option>
    </select>
  </label>
  <label class="field">
    Базова URL-адреса
    <input type="url" placeholder={DEFAULT_URL[f.type]} bind:value={f.baseUrl} />
    <small class="muted">Порожньо — офіційна адреса. Напр. https://openrouter.ai/api/v1 або http://localhost:11434/v1</small>
  </label>
  <label class="field">
    API-ключ
    <input type="password" autocomplete="off" required={!p} placeholder={p ? `${p.apiKeyHint} — залиште порожнім, щоб не змінювати` : ''} bind:value={f.apiKey} />
    {#if p}<small class="muted">Після зміни адреси чи типу ключ потрібно ввести заново</small>{/if}
  </label>
  <label class="field">
    Моделі
    <textarea rows="3" placeholder="Порожньо — усі доступні моделі" bind:value={f.models}></textarea>
    <small class="muted">Ідентифікатори через кому або з нового рядка — показувати лише їх (корисно, якщо провайдер не віддає список моделей)</small>
  </label>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <div class="row">
    {#if p}<button type="button" class="btn danger" disabled={busy} onclick={remove}>Видалити</button>{/if}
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
