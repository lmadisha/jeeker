import { en } from '@jeeker/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';

import AddPhone from '../../app/add-phone/page';

const { session } = vi.hoisted(() => ({ session: { token: 'fixture', startPin: vi.fn() } }));
vi.mock('../session', () => ({ useSession: () => session }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, back() {} }) }));

test('add-phone route renders the authenticated mobile number step', () => {
  const html = renderToStaticMarkup(<AddPhone />);
  expect(html).toContain(en.signIn.addPhoneTitle);
  expect(html).toContain(en.signIn.sendSms);
  expect(html).toContain(en.signIn.sendWhatsApp);
});
