<!-- Вибір моделі серед моделей усіх провайдерів користувача (FR-12) -->
<script lang="ts">
  import { getConversation, modelKey } from '#lib/chat/conversation.svelte.ts';
  import { chats, hasProviders } from '#lib/stores/chats.svelte.ts';

  const store = getConversation();
  const key = $derived(modelKey(store.target.providerId, store.target.model));
  const known = $derived(chats.models.some((g) => g.models.some((m) => modelKey(g.providerId, m.id) === key)));
</script>

<select class="model" aria-label="Модель" bind:value={() => key, (k) => store.setModel(k)} disabled={!hasProviders() || store.generating}>
  {#if !key}<option value="">Оберіть модель</option>{/if}
  {#if key && !known && chats.modelsLoaded}<option value={key}>{store.target.model} (недоступна)</option>{/if}
  {#each chats.models as g (g.providerId)}
    <optgroup label={g.error ? `${g.providerName} — ${g.error}` : g.providerName}>
      {#each g.models as m (m.id)}<option value={modelKey(g.providerId, m.id)}>{m.name}</option>{/each}
    </optgroup>
  {/each}
</select>

<style>
  .model {
    width: auto;
    max-width: min(360px, 60vw);
  }
</style>
