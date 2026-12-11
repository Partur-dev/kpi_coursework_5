import { redirect } from '@sveltejs/kit';
import { session } from '#lib/stores/session.svelte.ts';
import type { LayoutLoad } from './$types';

// Вхід і реєстрація — лише для гостей
export const load: LayoutLoad = async ({ parent }) => {
  await parent();
  if (session.user) redirect(307, '/');
};
