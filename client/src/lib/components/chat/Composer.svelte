<!-- Поле повідомлення: надсилання (FR-15), зупинка генерації (FR-20), додавання документів (FR-27) -->
<script lang="ts">
  import { ArrowUp, Plus, Square } from '@lucide/svelte';
  import { getConversation } from '#lib/chat/conversation.svelte.ts';
  import { hasProviders } from '#lib/stores/chats.svelte.ts';

  const store = getConversation();
  let input = $state('');
  let fileInput = $state<HTMLInputElement>();

  async function send(e?: Event) {
    e?.preventDefault();
    const content = input.trim();
    if (!content || store.generating) return;
    input = '';
    if (!(await store.send(content)) && !input) input = content; // не губимо текст, якщо надіслати не вдалося
  }

  async function upload(list: FileList | null) {
    if (list?.length) await store.upload(list);
    if (fileInput) fileInput.value = '';
  }
</script>

<form class="composer" onsubmit={send}>
  <button
    type="button"
    class="btn ghost icon"
    aria-label="Додати документи"
    title="Додати документи: txt, md, csv, json, pdf, docx (до 10 МБ, до 5 за раз)"
    disabled={!hasProviders()}
    onclick={() => fileInput?.click()}><Plus size={20} /></button
  >
  <input type="file" multiple hidden accept=".txt,.md,.csv,.json,.pdf,.docx" bind:this={fileInput} onchange={(e) => upload(e.currentTarget.files)} />
  <textarea
    rows="1"
    placeholder="Запитайте що завгодно…"
    aria-label="Повідомлення"
    disabled={!hasProviders()}
    bind:value={input}
    onkeydown={(e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) send(e);
    }}
  ></textarea>
  {#if store.generating}
    <button type="button" class="btn primary icon" aria-label="Зупинити генерацію" title="Зупинити" onclick={() => store.stop()}><Square size={16} /></button>
  {:else}
    <button class="btn primary icon" aria-label="Надіслати" disabled={!input.trim() || !hasProviders()}><ArrowUp size={18} /></button>
  {/if}
</form>

<style>
  .composer {
    display: flex;
    align-items: flex-end;
    gap: 0.4rem;
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 0.5rem;
  }
  .composer:focus-within {
    border-color: #9ca3af;
  }
  textarea {
    border: 0;
    resize: none;
    padding: 0.45rem 0.25rem;
    field-sizing: content;
    max-height: 200px;
    outline: none;
  }
</style>
