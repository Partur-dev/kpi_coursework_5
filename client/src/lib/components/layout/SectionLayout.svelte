<!-- Розділ з вкладками в бічній панелі (налаштування, адміністрування) і кнопкою повернення до чату -->
<script lang="ts">
  import { page } from '$app/state';
  import { ArrowLeft } from '@lucide/svelte';
  import type { Component, Snippet } from 'svelte';
  import MenuButton from './MenuButton.svelte';
  import Shell from './Shell.svelte';

  type Tab = { href: string; label: string; icon: Component };
  let { title, tabs, wide = false, children }: { title: string; tabs: Tab[]; wide?: boolean; children: Snippet } = $props();
</script>

<Shell>
  {#snippet sidebar()}
    <div class="brand">{title}</div>
    <nav>
      {#each tabs as { href, label, icon: Icon } (href)}
        <a class="nav-item" class:active={page.url.pathname === href} {href}><Icon size={18} /> {label}</a>
      {/each}
    </nav>
    <span class="spacer"></span>
    <footer><a class="nav-item" href="/"><ArrowLeft size={18} /> Назад до чату</a></footer>
  {/snippet}
  <div class="page" class:wide>
    <div class="row">
      <MenuButton />
      <a class="btn ghost menu-btn" href="/"><ArrowLeft size={18} /> До чату</a>
    </div>
    {@render children()}
  </div>
</Shell>

<style>
  .wide {
    padding: 2rem 1.5rem;
  }
  .wide > :global(*) {
    max-width: none;
  }
</style>
