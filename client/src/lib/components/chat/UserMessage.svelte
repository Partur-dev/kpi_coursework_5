<!-- Повідомлення користувача з можливістю редагування (FR-22) -->
<script lang="ts">
  import { Pencil } from '@lucide/svelte';
  import type { Message } from '#lib/api/types.ts';
  import { getConversation } from '#lib/chat/conversation.svelte.ts';

  let { message }: { message: Message } = $props();
  const store = getConversation();
  let draft = $state<string | null>(null); // текст під час редагування

  function save() {
    const content = draft?.trim();
    if (!content) return;
    draft = null;
    store.edit(message, content);
  }
</script>

<div class="user">
  {#if draft !== null}
    <div class="edit">
      <textarea rows="3" bind:value={draft} aria-label="Редагування повідомлення"></textarea>
      <div class="row">
        <span class="spacer"></span>
        <button class="btn sm" onclick={() => (draft = null)}>Скасувати</button>
        <button class="btn sm primary" onclick={save}>Надіслати</button>
      </div>
    </div>
  {:else}
    <!-- id 0 — повідомлення ще не збережене сервером -->
    {#if message.id && !store.generating}
      <button class="btn ghost icon act" aria-label="Редагувати повідомлення" onclick={() => (draft = message.content)}><Pencil size={15} /></button>
    {/if}
    <div class="bubble">{message.content}</div>
  {/if}
</div>

<style>
  .user {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 0.25rem;
    margin-bottom: 1.25rem;
  }
  .bubble {
    background: var(--soft);
    border-radius: 16px;
    padding: 0.6rem 1rem;
    max-width: 80%;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .act {
    opacity: 0;
    color: var(--muted);
  }
  .user:hover .act,
  .act:focus-visible {
    opacity: 1;
  }
  .edit {
    width: 80%;
    display: grid;
    gap: 0.5rem;
  }
</style>
