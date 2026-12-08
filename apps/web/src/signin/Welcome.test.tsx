import { dark, light } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import Welcome from './Welcome';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, replace() {} }) }));

test('welcome screen renders the pitch and a start button, with tokens only', () => {
  const html = renderToStaticMarkup(<Welcome />);
  expect(html).toContain(en.signIn.welcomeTitle);
  expect(html).toContain(en.signIn.start);
  expect(html).toContain(`light-dark(${light.action}, ${dark.action})`);
});
