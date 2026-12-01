import { spaceOnlyManager } from '#lib/gallery/space-only.svelte.ts';
import { Route } from '#lib/route.ts';
import { authenticate } from '#lib/utils/auth.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import { redirect } from '@sveltejs/kit';
import type { PageLoad } from './$types';

export const load = (async ({ url }) => {
  await authenticate(url);
  // Gallery: a space-only account has no Photos timeline of its own.
  if (spaceOnlyManager.spaceOnly) {
    redirect(307, Route.spaces());
  }
  const $t = await getFormatter();

  return {
    meta: {
      title: $t('photos'),
    },
  };
}) satisfies PageLoad;
