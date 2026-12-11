<!-- Каркас сторінок застосунку: бічна панель + основна область -->
<script lang="ts">
  import { afterNavigate } from '$app/navigation';
  import type { Snippet } from 'svelte';
  import { nav } from './nav.svelte.ts';

  let { sidebar, children }: { sidebar: Snippet; children: Snippet } = $props();

  afterNavigate(() => (nav.open = false));
</script>

<div class="shell" class:nav-open={nav.open}>
  <aside class="sidebar">{@render sidebar()}</aside>
  {@render children()}
</div>
