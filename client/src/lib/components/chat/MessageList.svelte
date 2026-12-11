<!-- Історія діалогу з автопрокруткою і порожніми станами (UC-07: немає провайдера) -->
<script lang="ts">
  import { tick } from 'svelte';
  import { getConversation } from '#lib/chat/conversation.svelte.ts';
  import { chats, hasProviders } from '#lib/stores/chats.svelte.ts';
  import AssistantMessage from './AssistantMessage.svelte';
  import UserMessage from './UserMessage.svelte';

  const store = getConversation();
  let scroller = $state<HTMLElement>();

  // відкритий діалог показуємо з кінця
  $effect(() => {
    store.conv?.id;
    scroller?.scrollTo(0, scroller.scrollHeight);
  });

  // автопрокрутка під час генерації, якщо користувач і так унизу
  $effect.pre(() => {
    void [store.last?.content, store.last?.reasoning, store.conv?.messages.length];
    if (scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120) tick().then(() => scroller?.scrollTo(0, scroller.scrollHeight));
  });
</script>

<div class="messages" bind:this={scroller}>
  {#if chats.modelsLoaded && !hasProviders()}
    <div class="empty">
      <h1>Підключіть провайдера моделей</h1>
      <p class="muted">Щоб почати діалог, додайте API-ключ OpenAI, Anthropic або сумісного сервісу.</p>
      <a class="btn primary" href="/settings/integrations">Додати провайдера</a>
    </div>
  {:else if !store.conv?.messages.length}
    <div class="empty">
      <h1>Чим можу допомогти?</h1>
      <p class="muted">Почніть новий діалог з AI-моделлю</p>
    </div>
  {:else}
    {#key store.conv.id}
      <div class="thread">
        {#each store.conv.messages as m}
          {#if m.role === 'user'}<UserMessage message={m} />{:else if m.role === 'assistant'}<AssistantMessage message={m} />{/if}
        {/each}
      </div>
    {/key}
  {/if}
</div>

<style>
  .messages {
    flex: 1;
    overflow-y: auto;
  }
  .empty {
    height: 100%;
    display: grid;
    place-content: center;
    justify-items: center;
    text-align: center;
    gap: 0.5rem;
    padding: 1rem;
  }
  .empty p {
    margin: 0 0 0.5rem;
  }
  .thread {
    max-width: 820px;
    margin: 0 auto;
    padding: 1.5rem 1rem;
  }
</style>
