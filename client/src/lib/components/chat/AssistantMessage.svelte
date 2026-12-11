<!-- Відповідь моделі: міркування (FR-17), markdown, виклики інструментів, джерела RAG (FR-29),
     статус і дії — регенерація (FR-21) та копіювання -->
<script lang="ts">
  import { Brain, Check, Copy, FileText, RefreshCw } from '@lucide/svelte';
  import type { Message } from '#lib/api/types.ts';
  import { getConversation } from '#lib/chat/conversation.svelte.ts';
  import { markdown } from '#lib/markdown.ts';
  import ToolCallCard from './ToolCallCard.svelte';

  let { message: m }: { message: Message } = $props();
  const store = getConversation();
  const extra = $derived(store.extra[m.id]);
  let copied = $state(false);

  async function copy() {
    await navigator.clipboard.writeText(m.content);
    copied = true;
    setTimeout(() => (copied = false), 1500);
  }
</script>

<div class="assistant">
  {#if m.reasoning}
    <details class="reasoning" open={m.status === 'streaming' && !m.content}>
      <summary><Brain size={15} /> Міркування</summary>
      <div class="md muted">{@html markdown(m.reasoning)}</div>
    </details>
  {/if}
  {#if m.content}
    <div class="md">{@html markdown(m.content)}</div>
  {:else if m.status === 'streaming' && !m.reasoning}
    <p class="muted typing">Генерація…</p>
  {/if}

  {#each m.toolCalls ?? [] as call (call.id)}
    <ToolCallCard {call} />
  {/each}

  {#if extra?.sources?.length}
    <p class="sources muted">
      <FileText size={14} /> Джерела: {extra.sources.map((s) => `${s.fileName} (фрагмент ${s.fragment})`).join(', ')}
    </p>
  {/if}
  {#if m.status === 'stopped'}
    <p><span class="badge">Генерацію зупинено</span></p>
  {:else if m.status === 'error'}
    <p class="error" role="alert">{extra?.error ?? 'Не вдалося отримати відповідь від моделі'}</p>
  {/if}
  {#if m.status !== 'streaming'}
    <div class="row actions">
      {#if m.id === store.lastAssistantId && !store.generating}
        <button class="btn ghost icon" aria-label="Згенерувати заново" title="Згенерувати заново" onclick={() => store.regenerate()}><RefreshCw size={16} /></button>
      {/if}
      {#if m.content}
        <button class="btn ghost icon" aria-label="Копіювати" title="Копіювати" onclick={copy}>
          {#if copied}<Check size={16} />{:else}<Copy size={16} />{/if}
        </button>
      {/if}
    </div>
  {/if}
</div>

<style>
  .assistant {
    margin-bottom: 1.5rem;
    overflow-wrap: anywhere;
  }
  .md :global(:first-child) {
    margin-top: 0;
  }
  .md :global(:last-child) {
    margin-bottom: 0;
  }
  .md :global(p),
  .md :global(ul),
  .md :global(ol),
  .md :global(table) {
    margin: 0.6em 0;
  }
  .md :global(:not(pre) > code) {
    background: var(--soft);
    padding: 0.1em 0.35em;
    border-radius: 4px;
  }
  .reasoning {
    border-left: 3px solid var(--border);
    padding: 0.25rem 0 0.25rem 0.75rem;
    margin-bottom: 0.75rem;
  }
  .reasoning summary {
    cursor: pointer;
    color: var(--muted);
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .reasoning .md {
    font-size: 0.9rem;
    margin-top: 0.5rem;
  }
  .sources {
    font-size: 0.85rem;
    display: flex;
    gap: 0.4rem;
    align-items: baseline;
  }
  .actions {
    margin-top: 0.4rem;
    gap: 0.1rem;
    color: var(--muted);
  }
  .typing {
    animation: pulse 1.2s infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.4;
    }
  }
</style>
