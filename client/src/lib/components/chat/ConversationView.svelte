<!-- Робочий діалог (ТЗ рис. 4.5): заголовок з моделлю й параметрами, історія, файли і поле вводу -->
<script lang="ts">
  import { getConversation } from '#lib/chat/conversation.svelte.ts';
  import MenuButton from '#lib/components/layout/MenuButton.svelte';
  import Composer from './Composer.svelte';
  import FileChips from './FileChips.svelte';
  import GenerationSettings from './GenerationSettings.svelte';
  import MessageList from './MessageList.svelte';
  import ModelSelect from './ModelSelect.svelte';

  const store = getConversation();
</script>

<main class="conv">
  <header>
    <MenuButton />
    <ModelSelect />
    <span class="spacer"></span>
    <GenerationSettings />
  </header>
  <MessageList />
  <div class="bottom">
    {#if store.error}<p class="error" role="alert">{store.error}</p>{/if}
    <FileChips />
    <Composer />
  </div>
</main>

<style>
  .conv {
    display: flex;
    flex-direction: column;
    height: 100dvh;
    min-width: 0;
  }
  header {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--border);
  }
  .bottom {
    width: 100%;
    max-width: 820px;
    margin: 0 auto;
    padding: 0 1rem 1.5rem;
  }
</style>
