<!-- Новий діалог: модель і параметри обираються до першого повідомлення -->
<script lang="ts">
  import { getConversation } from '#lib/chat/conversation.svelte.ts';
  import ConversationView from '#lib/components/chat/ConversationView.svelte';

  getConversation().open(null);
</script>

<ConversationView />
