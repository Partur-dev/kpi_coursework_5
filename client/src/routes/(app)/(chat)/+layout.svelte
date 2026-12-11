<!-- Головна сторінка (ТЗ рис. 4.2): список діалогів і робочий діалог. Стор діалогу створюється тут,
     а не на сторінці, щоб генерація не переривалась при переході «новий діалог» → /c/[id] -->
<script lang="ts">
  import { ConversationStore, setConversation } from '#lib/chat/conversation.svelte.ts';
  import ChatSidebar from '#lib/components/chat/ChatSidebar.svelte';
  import Shell from '#lib/components/layout/Shell.svelte';

  let { children } = $props();
  setConversation(new ConversationStore());
</script>

<Shell>
  {#snippet sidebar()}<ChatSidebar />{/snippet}
  {@render children()}
</Shell>
