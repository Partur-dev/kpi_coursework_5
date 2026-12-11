<!-- Налаштування: вкладки «Профіль» і «Інтеграції» (ТЗ рис. 4.3, 4.4) -->
<script lang="ts">
  import { Link, User } from '@lucide/svelte';
  import SectionLayout from '#lib/components/layout/SectionLayout.svelte';

  let { children } = $props();
  const tabs = [
    { href: '/settings/profile', label: 'Профіль', icon: User },
    { href: '/settings/integrations', label: 'Інтеграції', icon: Link },
  ];
</script>

<SectionLayout title="Налаштування" {tabs}>{@render children()}</SectionLayout>
