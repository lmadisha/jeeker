import { hasTabs } from '@jeeker/shared';
import type { Href, useRouter } from 'expo-router';

/** Opens a page. A main screen is returned to, because a push would add a second set of tabs. */
export function openPage(router: ReturnType<typeof useRouter>, href: Href) {
  if (typeof href === 'string' && hasTabs(href)) router.dismissTo(href);
  else router.push(href);
}
