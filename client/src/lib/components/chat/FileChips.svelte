<!-- Файли бази знань діалогу зі статусом обробки (FR-27, FR-28) -->
<script lang="ts">
  import { FileText, LoaderCircle, X } from '@lucide/svelte';
  import type { FileItem } from '#lib/api/types.ts';
  import { getConversation } from '#lib/chat/conversation.svelte.ts';

  const store = getConversation();

  function remove(f: FileItem) {
    if (confirm(`Видалити файл «${f.name}» з бази знань діалогу?`)) store.removeFile(f);
  }
</script>

{#if store.files.length}
  <div class="files">
    {#each store.files as f (f.id)}
      <span class="chip" class:failed={f.status === 'error'} title={f.error ?? (f.status === 'processing' ? 'Обробка…' : 'Готово')}>
        {#if f.status === 'processing'}<LoaderCircle size={14} class="spin" />{:else}<FileText size={14} />{/if}
        {f.name}
        <button class="btn ghost icon" aria-label="Видалити файл {f.name}" onclick={() => remove(f)}><X size={12} /></button>
      </span>
    {/each}
  </div>
{/if}

<style>
  .files {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-bottom: 0.5rem;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.85rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 0.1rem 0.15rem 0.1rem 0.6rem;
  }
  .chip.failed {
    border-color: var(--danger);
    color: var(--danger);
  }
  .chip :global(.spin) {
    animation: spin 1s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
