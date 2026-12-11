<script lang="ts">
  import { Menu } from '@lucide/svelte';
  import { nav } from './nav.svelte.ts';
</script>

<button class="btn ghost icon menu-btn" aria-label="Меню" aria-expanded={nav.open} onclick={() => (nav.open = !nav.open)}><Menu size={18} /></button>
