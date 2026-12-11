<!-- Виклик інструмента MCP: аргументи, результат і підтвердження користувачем (FR-19) -->
<script lang="ts">
  import { Check, Wrench, X } from '@lucide/svelte';
  import type { ToolCall } from '#lib/api/types.ts';
  import { getConversation } from '#lib/chat/conversation.svelte.ts';

  let { call }: { call: ToolCall } = $props();
  const store = getConversation();
  const statusText = { pending: 'Очікує підтвердження', approved: 'Виконано', rejected: 'Відхилено' };
  const result = $derived(store.toolResults[call.id]);
</script>

<div class="tool card">
  <div class="row">
    <Wrench size={15} /> <b>{call.name}</b>
    <span class="badge" class:green={call.status === 'approved'} class:red={call.status === 'rejected'}>{statusText[call.status]}</span>
  </div>
  <details><summary>Аргументи</summary><pre>{JSON.stringify(call.arguments, null, 2)}</pre></details>
  {#if result !== undefined}
    <details><summary>Результат</summary><pre>{result}</pre></details>
  {/if}
  {#if call.status === 'pending' && !store.busy}
    {#if call.id in store.decisions}
      <p class="muted">{store.decisions[call.id] ? 'Дозволено' : 'Відхилено'} — оберіть рішення для решти викликів</p>
    {:else}
      <div class="row">
        <button class="btn sm primary" onclick={() => store.decide(call, true)}><Check size={15} /> Дозволити</button>
        <button class="btn sm" onclick={() => store.decide(call, false)}><X size={15} /> Відхилити</button>
      </div>
    {/if}
  {/if}
</div>

<style>
  .tool {
    display: grid;
    gap: 0.4rem;
    margin: 0.75rem 0;
    padding: 0.75rem 1rem;
  }
  summary {
    cursor: pointer;
    color: var(--muted);
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  pre {
    margin: 0.4rem 0 0;
    max-height: 300px;
  }
  p {
    margin: 0;
  }
</style>
