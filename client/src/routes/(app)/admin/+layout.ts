import { redirect } from '@sveltejs/kit';
import { session } from '#lib/stores/session.svelte.ts';
import type { LayoutLoad } from './$types';

// Адміністрування — лише для ролі admin (сервер перевіряє це незалежно)
export const load: LayoutLoad = async ({ parent }) => {
  await parent();
  if (session.user?.role !== 'admin') redirect(307, '/');
};
