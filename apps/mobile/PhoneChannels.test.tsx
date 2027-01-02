// @vitest-environment jsdom

import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import { createSession, me, requestPin } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { act, type ReactNode } from 'react';
import { expect, test, vi } from 'vitest';

import Phone from './src/signin/Phone';
import Pin from './src/signin/Pin';

const { createRoot } = createRequire(resolve('apps/web/package.json'))('react-dom/client') as typeof import('react-dom/client');
const session = vi.hoisted(() => ({
  token: 'fixture-session', startPin: vi.fn(), phone: '', phoneChannel: 'sms', pinMethod: 'phone', resendWait: 0,
}));
vi.mock('@jeeker/api-client', async (load) => ({ ...await load<typeof import('@jeeker/api-client')>(), createSession: vi.fn(), requestPin: vi.fn() }));
vi.mock('expo-router', () => ({ useRouter: () => ({ push() {} }), Redirect: () => null, useFocusEffect() {} }));
vi.mock('react-native', () => ({ BackHandler: { addEventListener: () => ({ remove() {} }) } }));
vi.mock('./src/session', () => ({ useSession: () => session }));
vi.mock('./src/config', () => ({ apiBaseUrl: 'https://api.example.test' }));
vi.mock('./src/components/Select', () => ({ Select: () => null }));
vi.mock('./src/components/ScreenState', () => ({ LoadingState: () => null }));
vi.mock('./src/signin/ui', () => ({
  Body: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  Button: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <button onClick={onPress} disabled={disabled}>{label}</button>,
  ErrorText: ({ children }: { children: ReactNode }) => <p role="alert">{children}</p>,
  Field: ({ value, onChangeText }: { value: string; onChangeText: (value: string) => void }) =>
    <input value={value} onChange={(event) => onChangeText(event.target.value)} />,
  Screen: ({ children }: { children: ReactNode }) => <main>{children}</main>,
  Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
}));

test.each([
  [en.signIn.sendSms, 'sms', false],
  [en.signIn.sendWhatsApp, 'whatsapp', false],
  [en.signIn.sendWhatsApp, 'whatsapp', true],
])('%s carries %s through to resend (linking: %s)', async (label, channel, linking) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks();
  const link = vi.spyOn(me.phone, 'request').mockResolvedValue(undefined);
  const container = document.createElement('div');
  const root = createRoot(container);
  const click = (text: string) => act(async () => {
    const button = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === text);
    expect(button).toBeDefined();
    button!.click();
  });
  try {
    session.phone = '';
    const onPhoneCode = linking ? vi.fn() : undefined;
    await act(async () => root.render(<Phone {...(onPhoneCode && { onPhoneCode })} />));
    await act(async () => {
      const input = container.querySelector('input')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '0821234567');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(label);
    expect(session.startPin).toHaveBeenCalledWith('+27821234567', undefined, 'phone', channel);
    const [phone, , pinMethod, phoneChannel] = session.startPin.mock.lastCall!;
    Object.assign(session, { phone, pinMethod, phoneChannel });
    await act(async () => root.render(linking ? <Pin onPhoneVerified={vi.fn()} /> : <Pin />));
    await click(en.signIn.resend);
    const send = linking ? link : vi.mocked(requestPin);
    expect(send.mock.calls.map(([, target]) => target)).toEqual([{ phone, channel }, { phone, channel }]);
  } finally {
    await act(async () => root.unmount());
    link.mockRestore();
    vi.unstubAllGlobals();
  }
});

test('a send and a resend refused without a named wait ask to wait, not for another PIN', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks();
  vi.mocked(requestPin).mockRejectedValue({ code: 'rate_limited' });
  const container = document.createElement('div');
  const root = createRoot(container);
  const click = (text: string) => act(async () =>
    [...container.querySelectorAll('button')].find((button) => button.textContent === text)!.click());
  try {
    session.phone = '';
    await act(async () => root.render(<Phone />));
    await act(async () => {
      const input = container.querySelector('input')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '0821234567');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(en.signIn.sendSms);
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(errorText('rate_limited'));
    expect(session.startPin).not.toHaveBeenCalled();

    session.phone = '+27821234567';
    await act(async () => root.render(<Pin />));
    await click(en.signIn.resend);
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(errorText('rate_limited'));
  } finally {
    await act(async () => root.unmount());
    session.phone = '';
    vi.mocked(requestPin).mockReset();
    vi.unstubAllGlobals();
  }
});

test.each(['too_many_codes', 'sms_paused'])('%s keeps number entry and resend where they are', async (reason) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks();
  const refusal = { code: 'rate_limited', details: { retry_after_seconds: 2400, reason } };
  vi.mocked(requestPin).mockRejectedValue(refusal);
  const container = document.createElement('div');
  const root = createRoot(container);
  const click = (text: string) => act(async () =>
    [...container.querySelectorAll('button')].find((button) => button.textContent === text)!.click());
  try {
    session.phone = '';
    await act(async () => root.render(<Phone />));
    await act(async () => {
      const input = container.querySelector('input')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '0821234567');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(en.signIn.sendSms);
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(errorText(reason));
    expect(session.startPin).not.toHaveBeenCalled();

    session.phone = '+27821234567';
    await act(async () => root.render(<Pin />));
    await click(en.signIn.resend);
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(errorText(reason));
    expect([...container.querySelectorAll('button')].map((button) => button.textContent)).toContain(en.signIn.resend);
  } finally {
    await act(async () => root.unmount());
    vi.mocked(requestPin).mockReset();
    vi.unstubAllGlobals();
  }
});

test.each([
  ['phone', '+27821234567', 'PIN', 'PINs'],
  ['email', 'owner@example.net', 'code', 'codes'],
])('a locked %s code check shows the time and disables resend', async (pinMethod, phone, code, codes) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const now = vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 27, 14, 22).getTime());
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    Object.assign(session, { phone, pinMethod });
    vi.mocked(createSession).mockRejectedValueOnce({
      code: 'rate_limited', details: { retry_after_seconds: 480, reason: 'new_pin_required' },
    });
    await act(async () => root.render(<Pin />));
    await act(async () => {
      const input = container.querySelector('input')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '123456');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === en.signIn.verify)!.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(`Too many wrong ${codes}. You can ask for a new ${code} from 14:30.`);
    expect([...container.querySelectorAll('button')].find((button) => button.textContent === `Send a new ${code} in 8 min`)?.disabled).toBe(true);
  } finally {
    await act(async () => root.unmount());
    Object.assign(session, { phone: '', pinMethod: 'phone' });
    now.mockRestore();
    vi.unstubAllGlobals();
  }
});

test('the countdown follows the clock after the app was in the background', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers({ now: new Date(2026, 11, 27, 14, 22) });
  const container = document.createElement('div');
  const root = createRoot(container);
  const resend = (label: string) => [...container.querySelectorAll('button')].find((button) => button.textContent === label);
  try {
    Object.assign(session, { phone: '+27821234567', resendWait: 480 });
    await act(async () => root.render(<Pin />));
    expect(resend('Send a new PIN in 8 min')?.disabled).toBe(true);
    // The phone stops timers in the background, so only one tick runs when the app comes back.
    vi.setSystemTime(new Date(2026, 11, 27, 14, 29, 29));
    await act(async () => vi.advanceTimersToNextTimer());
    expect(resend('Send a new PIN in 30s')?.disabled).toBe(true);
    vi.setSystemTime(new Date(2026, 11, 27, 14, 31));
    await act(async () => vi.advanceTimersToNextTimer());
    expect(resend(en.signIn.resend)?.disabled).toBe(false);
  } finally {
    await act(async () => root.unmount());
    Object.assign(session, { phone: '', resendWait: 0 });
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
