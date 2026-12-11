import { redirect } from '@sveltejs/kit';
import { session } from '#lib/stores/session.svelte.ts';
import type { LayoutLoad } from './$types';

// Решта застосунку — лише після входу (FR-04)
export const load: LayoutLoad = async ({ parent }) => {
  await parent();
  if (!session.user) redirect(307, '/login');
};
