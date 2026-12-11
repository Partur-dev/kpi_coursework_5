import { loadSession } from '#lib/stores/session.svelte.ts';
import type { LayoutLoad } from './$types';

// SPA: усі дані залежать від сесії користувача, тож рендер лише в браузері
export const ssr = false;

export const load: LayoutLoad = async () => {
  await loadSession();
};
