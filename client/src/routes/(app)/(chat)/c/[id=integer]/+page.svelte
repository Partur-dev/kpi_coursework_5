<script lang="ts">
  import { page } from '$app/state';
  import { getConversation } from '#lib/chat/conversation.svelte.ts';
  import ConversationView from '#lib/components/chat/ConversationView.svelte';

  const store = getConversation();
  $effect(() => store.open(Number(page.params.id)));
</script>

<ConversationView />
