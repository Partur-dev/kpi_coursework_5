<!-- Адміністрування (FR-31..FR-34) -->
<script lang="ts">
  import { ScrollText, Users } from '@lucide/svelte';
  import SectionLayout from '#lib/components/layout/SectionLayout.svelte';

  let { children } = $props();
  const tabs = [
    { href: '/admin/users', label: 'Користувачі', icon: Users },
    { href: '/admin/errors', label: 'Журнал помилок', icon: ScrollText },
  ];
</script>

<SectionLayout title="Адміністрування" {tabs} wide>{@render children()}</SectionLayout>
