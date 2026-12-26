import { dark, light } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import RootLayout from '../app/layout';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({}) }));

test('serves a themed loading mark before hydration', () => {
  const html = renderToStaticMarkup(
    <RootLayout>
      <main>{en.appName}</main>
    </RootLayout>,
  );

  expect(html).toContain('role="status"');
  expect(html).toContain(`aria-label="${en.startupLoading}"`);
  expect(html).toContain('viewBox="0 0 120 120"');
  expect(html).toContain(`light-dark(${light.action}, ${dark.action})`);
});
