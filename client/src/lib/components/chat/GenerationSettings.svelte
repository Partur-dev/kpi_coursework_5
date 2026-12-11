<!-- Параметри генерації діалогу (FR-14): відкривається з заголовка діалогу -->
<script lang="ts">
  import { SlidersHorizontal } from '@lucide/svelte';
  import { errorText } from '#lib/api/client.ts';
  import { getConversation } from '#lib/chat/conversation.svelte.ts';
  import { hasProviders } from '#lib/stores/chats.svelte.ts';

  const store = getConversation();
  let open = $state(false);
  let error = $state('');
  let form = $state({ temperature: null as number | null, topP: null as number | null, maxTokens: null as number | null, systemPrompt: '', thinking: false, tools: true });

  // при зміні діалогу чи старті генерації форма закривається
  $effect(() => {
    void [store.conv?.id, store.busy];
    open = false;
  });

  function toggle() {
    const s = store.target.settings;
    form = { temperature: s.temperature ?? null, topP: s.topP ?? null, maxTokens: s.maxTokens ?? null, systemPrompt: s.systemPrompt ?? '', thinking: !!s.thinking, tools: s.tools !== false };
    error = '';
    open = !open;
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    const num = (v: number | null) => (v == null || Number.isNaN(v) ? undefined : v); // порожньо — типове значення провайдера
    try {
      await store.saveSettings({
        temperature: num(form.temperature),
        topP: num(form.topP),
        maxTokens: num(form.maxTokens),
        systemPrompt: form.systemPrompt.trim() || undefined,
        thinking: form.thinking || undefined,
        tools: form.tools ? undefined : false,
      });
      open = false;
    } catch (err) {
      error = errorText(err);
    }
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (open = false)} />

<button class="btn icon" aria-label="Параметри генерації" aria-expanded={open} disabled={!hasProviders()} onclick={toggle}>
  <SlidersHorizontal size={18} />
</button>
{#if open}
  <form class="settings card form" onsubmit={save}>
    <h2>Параметри генерації</h2>
    <p class="muted">Порожнє поле — типове значення моделі.</p>
    <label class="field">Температура (0–2)<input type="number" min="0" max="2" step="0.1" bind:value={form.temperature} /></label>
    <label class="field">top_p (0–1)<input type="number" min="0" max="1" step="0.05" bind:value={form.topP} /></label>
    <label class="field">Максимум токенів відповіді<input type="number" min="1" step="1" bind:value={form.maxTokens} /></label>
    <label class="field">Системний промпт<textarea rows="4" maxlength="20000" bind:value={form.systemPrompt}></textarea></label>
    <label class="check"><input type="checkbox" bind:checked={form.thinking} /> Міркування (thinking)</label>
    <label class="check"><input type="checkbox" bind:checked={form.tools} /> Інструменти MCP</label>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="row">
      <span class="spacer"></span>
      <button type="button" class="btn" onclick={() => (open = false)}>Скасувати</button>
      <button class="btn primary">Зберегти</button>
    </div>
  </form>
{/if}

<style>
  .settings {
    position: absolute;
    top: calc(100% + 0.25rem);
    right: 1rem;
    width: min(360px, calc(100vw - 2rem));
    background: #fff;
    z-index: 5;
    box-shadow: 0 10px 30px #0002;
    gap: 0.75rem;
  }
  .settings p {
    margin: 0;
  }
</style>
