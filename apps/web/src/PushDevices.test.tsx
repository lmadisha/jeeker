// @vitest-environment jsdom

import { getMe } from '@jeeker/api-client';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

import { MeProvider } from './me';
import SignedIn from './signin/SignedIn';

vi.mock('@jeeker/api-client', async (load) => ({ ...await load<typeof import('@jeeker/api-client')>(), ApiError: Error, getMe: vi.fn(), listNotifications: vi.fn(), watchChat: vi.fn(() => () => {}) }));
const { router, signOut } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() }, signOut: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/' }));
vi.mock('./session', () => ({ useSession: () => ({ token: 'session', signOut }) }));
vi.mock('./useChatVisible', () => ({ useChatVisible: () => false }));

test('the signed-in web account leaves browser notification permissions alone', async () => {
  const requestPermission = vi.fn();
  vi.stubGlobal('Notification', { requestPermission });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.mocked(getMe).mockResolvedValue({
    id: 'user', types: ['client'], level: 1, admin_level: null, suspended: false,
    details_complete: true, permissions: {}, first_name: 'Lebo', photo_url: null, email: 'lebo@example.test', email_verified: true, phone: null, pendingEmail: null,
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<MeProvider><SignedIn /></MeProvider>));
    expect(container.textContent).not.toContain('Send a test notification');
    expect(requestPermission).not.toHaveBeenCalled();
    expect(router.replace).toHaveBeenCalledWith('/jobs');
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

test('a suspended account sees the suspended screen and can only sign out', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.mocked(getMe).mockResolvedValue({
    id: 'user', types: ['client'], level: 1, admin_level: null, suspended: true,
    details_complete: true, permissions: {}, first_name: 'Lebo', photo_url: null, email: null, email_verified: false, phone: null, pendingEmail: null,
  });
  router.push.mockClear();
  router.replace.mockClear();
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<MeProvider><SignedIn /></MeProvider>));
    expect(container.textContent).toContain('Your account is suspended');
    const labels = [...container.querySelectorAll('button')].map((item) => item.textContent);
    expect(labels).toEqual(['Sign out']);
    expect(router.replace).not.toHaveBeenCalled();
    await act(async () => container.querySelector('button')!.click());
    expect(signOut).toHaveBeenCalledOnce();
    expect(router.replace).toHaveBeenCalledWith('/');
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
