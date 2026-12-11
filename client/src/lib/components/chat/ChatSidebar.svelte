<!-- Бічна панель чату: новий діалог, пошук (FR-10), список діалогів (FR-09) і навігація (ТЗ рис. 4.2) -->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { Pencil, Settings, Shield, Trash2, User } from '@lucide/svelte';
  import { errorText } from '#lib/api/client.ts';
  import type { ConversationItem } from '#lib/api/types.ts';
  import { chats, hasProviders, loadList, loadModels, removeConversation } from '#lib/stores/chats.svelte.ts';
  import { session } from '#lib/stores/session.svelte.ts';

  let error = $state('');
  const activeId = $derived(page.params.id ? Number(page.params.id) : null);

  loadModels().catch((e) => (error = errorText(e)));

  // пошук у реальному часі з невеликою затримкою
  $effect(() => {
    chats.q;
    const t = setTimeout(() => loadList().then(() => (error = ''), (e) => (error = errorText(e))), 250);
    return () => clearTimeout(t);
  });

  async function remove(c: ConversationItem) {
    if (!confirm(`Видалити діалог «${c.title}» разом з файлами? Цю дію не можна скасувати.`)) return;
    try {
      await removeConversation(c.id);
      if (activeId === c.id) goto('/');
    } catch (e) {
      error = errorText(e);
    }
  }
</script>

<div class="brand">AI Chatbot</div>
<button class="btn primary" disabled={!hasProviders()} title={hasProviders() ? '' : 'Спершу додайте провайдера моделей'} onclick={() => goto('/')}>
  <Pencil size={16} /> Новий діалог
</button>
<input type="search" placeholder="Пошук діалогів" aria-label="Пошук діалогів" bind:value={chats.q} />
{#if error}<p class="error">{error}</p>{/if}
<nav class="list">
  {#each chats.list as c (c.id)}
    <div class="item" class:active={c.id === activeId}>
      <a class="nav-item" href="/c/{c.id}" title={c.title}>{c.title}</a>
      <button class="btn ghost icon del" aria-label="Видалити діалог" onclick={() => remove(c)}><Trash2 size={15} /></button>
    </div>
  {:else}
    <p class="muted empty">{chats.q ? 'Нічого не знайдено' : 'Діалогів ще немає'}</p>
  {/each}
</nav>
<footer>
  <a class="nav-item" href="/settings/integrations"><Settings size={18} /> Налаштування</a>
  <a class="nav-item" href="/settings/profile"><User size={18} /> {session.user?.name || 'Профіль'}</a>
  {#if session.user?.role === 'admin'}
    <a class="nav-item" href="/admin/users"><Shield size={18} /> Адміністрування</a>
  {/if}
</footer>

<style>
  .list {
    flex: 1;
    overflow-y: auto;
    display: grid;
    align-content: start;
    gap: 2px;
  }
  .item {
    display: flex;
    align-items: center;
    border-radius: var(--radius);
  }
  .item:hover,
  .item.active {
    background: var(--soft);
  }
  .item .nav-item {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    display: block;
    background: none;
  }
  .del {
    opacity: 0;
    color: var(--muted);
  }
  .item:hover .del,
  .del:focus-visible {
    opacity: 1;
  }
  .empty {
    padding: 0.5rem 0.75rem;
    margin: 0;
  }
</style>
