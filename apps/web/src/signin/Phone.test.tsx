import { createSession, me, requestPin } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { PHONE_COUNTRIES } from '@jeeker/shared';
import { isValidElement, type ReactNode } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';

import Phone from './Phone';
import Pin from './Pin';

const { push, session } = vi.hoisted(() => ({
  push: vi.fn(),
  session: { startPin: vi.fn(), phone: '', phoneChannel: 'sms', pinMethod: 'phone', resendWait: 0 },
}));

vi.mock('@jeeker/api-client', async (load) => ({ ...await load<typeof import('@jeeker/api-client')>(), createSession: vi.fn(), requestPin: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('../session', () => ({ useSession: () => session }));

// Exercise the rendered handlers in Node, as in the other web form tests.
function noop() {}
const state = new Map<string, unknown[]>();
let path = '';
let hook = 0;
let phoneForm: ReactNode;

vi.mock('react', async (load) => ({
  ...await load<typeof import('react')>(),
  useState: <T,>(initial: T | (() => T)) => {
    const slots = state.get(path) ?? [];
    state.set(path, slots);
    const index = hook++;
    if (!(index in slots)) slots[index] = initial instanceof Function ? initial() : initial;
    return [slots[index], (value: T) => { slots[index] = value; }];
  },
  useId: () => path,
  useSyncExternalStore: () => 'online',
  useRef: (current: unknown) => ({ current }),
  useEffect: noop,
  useLayoutEffect: noop,
}));

type Props = {
  children?: ReactNode;
  onClick?: () => void;
  onChange?: (event: { target: { value: string } }) => void;
  onKeyDown?: (event: { key: string; preventDefault: () => void }) => void;
  onSubmit?: (event: { preventDefault: () => void }) => Promise<void>;
  [name: string]: unknown;
};

function nodes() {
  const found: Props[] = [];
  function visit(node: ReactNode, position: string) {
    if (Array.isArray(node)) return node.forEach((child, index) => visit(child, `${position}.${index}`));
    if (!isValidElement<Props>(node)) return;
    if (typeof node.type === 'function') {
      path = position;
      hook = 0;
      visit((node.type as (props: Props) => ReactNode)(node.props), `${position}.child`);
    } else {
      found.push({ ...node.props, tag: node.type });
      visit(node.props.children, `${position}.children`);
    }
  }
  visit(phoneForm, 'phone');
  return found;
}

function find(prop: string, value: unknown) {
  const node = nodes().find((entry) => entry[prop] === value);
  if (!node) throw new Error(`Missing element with ${prop}=${String(value)}`);
  return node;
}

function enterPhone(value: string) {
  find('type', 'tel').onChange!({ target: { value } });
}

beforeEach(() => {
  phoneForm = <Phone />;
  session.phone = '';
  state.clear();
  vi.clearAllMocks();
});

test('defaults to South Africa, formats the number as it is typed and requests a PIN in E.164', async () => {
  expect(find('children', '+27')).toBeTruthy();
  for (const digit of '0294924995') enterPhone(String(find('type', 'tel').value) + digit);
  expect(find('type', 'tel').value).toBe('029 492 4995');
  await find('tag', 'form').onSubmit!({ preventDefault: noop });
  expect(requestPin).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ baseUrl: expect.any(String) }), { phone: '+27294924995', channel: 'sms' });
  expect(session.startPin).toHaveBeenCalledWith('+27294924995', undefined, 'phone', 'sms');
  expect(push).toHaveBeenCalledWith('/pin');
});

test('shows the existing error for an impossible number without requesting a PIN', async () => {
  enterPhone('029');
  await find('tag', 'form').onSubmit!({ preventDefault: noop });
  expect(find('role', 'alert').children).toContain(errorText('validation_failed'));
  expect(requestPin).not.toHaveBeenCalled();
});

test('lists South Africa first and can choose another country by dial-code search and keyboard', () => {
  enterPhone('0236618300');
  find('aria-haspopup', 'listbox').onClick!();
  expect(find('role', 'option').children).toContain('South Africa (+27)');
  find('aria-label', en.signIn.countrySearch).onChange!({ target: { value: '+39' } });
  const options = nodes().filter((node) => node.role === 'option');
  expect(options[0]?.children).toContain('Italy (+39)');
  find('role', 'listbox').onKeyDown!({ key: 'Enter', preventDefault: noop });
  expect(find('children', '+39')).toBeTruthy();
  expect(find('type', 'tel').value).toBe('02 3661 8300');
});

test('pasting an international number switches the code and keeps the national number', () => {
  enterPhone('+39 02 3661 8300');
  expect(find('children', '+39')).toBeTruthy();
  expect(find('type', 'tel').value).toBe('02 3661 8300');
});

test('typing an international number applies the country code and formats the remaining digits', () => {
  for (const character of '+27821234567') enterPhone(String(find('type', 'tel').value) + character);
  expect(find('children', '+27')).toBeTruthy();
  expect(find('type', 'tel').value).toBe('82 123 4567');
});

test('every listed phone country has an English name', () => {
  const names: Partial<Record<string, string>> = en.countries;
  expect(PHONE_COUNTRIES.filter(({ country }) => !names[country]?.trim())).toEqual([]);
});


test('adding a mobile number stays on the entry step when sending fails offline', async () => {
  const onPhoneCode = vi.fn();
  const send = vi.spyOn(me.phone, 'request').mockRejectedValueOnce({ code: 'network_error' });
  try {
    phoneForm = <Phone onPhoneCode={onPhoneCode} />;
    enterPhone('0294924995');
    await find('tag', 'form').onSubmit!({ preventDefault: noop });
    expect(send).toHaveBeenCalledOnce();
    expect(find('role', 'alert').children).toContain(errorText('network_error'));
    expect(onPhoneCode).not.toHaveBeenCalled();
  } finally {
    send.mockRestore();
  }
});

test('WhatsApp from number entry carries through to resend', async () => {
  enterPhone('0294924995');
  await find('children', en.signIn.sendWhatsApp).onClick!();
  expect(session.startPin).toHaveBeenCalledWith('+27294924995', undefined, 'phone', 'whatsapp');
  const [phone, , pinMethod, phoneChannel] = session.startPin.mock.lastCall!;
  Object.assign(session, { phone, pinMethod, phoneChannel });
  phoneForm = <Pin />;
  state.clear();
  await find('children', en.signIn.resend).onClick!();
  expect(vi.mocked(requestPin).mock.calls.map(([, target]) => target)).toEqual([
    { phone, channel: 'whatsapp' }, { phone, channel: 'whatsapp' },
  ]);
});

test('after a failed WhatsApp send, the resend wait for that number shows an error instead of the PIN screen', async () => {
  enterPhone('0294924995');
  vi.mocked(requestPin)
    .mockRejectedValueOnce({ code: 'sign_in_unavailable' })
    .mockRejectedValueOnce({ code: 'rate_limited', details: { retry_after_seconds: 25 } });
  await find('children', en.signIn.sendWhatsApp).onClick!();
  expect(find('role', 'alert').children).toContain(en.signIn.whatsAppUnavailable.replace('{seconds}', '30'));
  await find('tag', 'form').onSubmit!({ preventDefault: noop });
  expect(session.startPin).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
  expect(find('role', 'alert').children).toContain(errorText('pin_resend_too_soon'));
});

test.each(['send', 'resend'] as const)('a %s refused without a named wait asks to wait, not for another PIN', async (operation) => {
  vi.mocked(requestPin).mockRejectedValueOnce({ code: 'rate_limited' });
  if (operation === 'send') {
    enterPhone('0294924995');
    await find('tag', 'form').onSubmit!({ preventDefault: noop });
  } else {
    Object.assign(session, { phone: '+27294924995', pinMethod: 'phone', phoneChannel: 'sms' });
    phoneForm = <Pin />;
    await find('children', en.signIn.resend).onClick!();
  }
  expect(find('role', 'alert').children).toContain(errorText('rate_limited'));
  expect(session.startPin).not.toHaveBeenCalled();
});

test.each(['too_many_codes', 'sms_paused'])('%s sent no code, so number entry stays and says why', async (reason) => {
  enterPhone('0294924995');
  vi.mocked(requestPin).mockRejectedValueOnce({ code: 'rate_limited', details: { retry_after_seconds: 2400, reason } });
  await find('tag', 'form').onSubmit!({ preventDefault: noop });
  expect(find('role', 'alert').children).toContain(errorText(reason));
  expect(session.startPin).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
});

test.each(['too_many_codes', 'sms_paused'])('a resend refused with %s says why and starts no countdown', async (reason) => {
  Object.assign(session, { phone: '+27294924995', pinMethod: 'phone', phoneChannel: 'sms' });
  phoneForm = <Pin />;
  vi.mocked(requestPin).mockRejectedValueOnce({ code: 'rate_limited', details: { retry_after_seconds: 2400, reason } });
  await find('children', en.signIn.resend).onClick!();
  expect(find('role', 'alert').children).toContain(errorText(reason));
  expect(find('children', en.signIn.resend)).toBeTruthy();
});

test('requesting a locked email code shows the time and stays on entry', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 27, 14, 22).getTime());
  try {
    phoneForm = <Phone email />;
    find('type', 'email').onChange!({ target: { value: 'owner@example.net' } });
    vi.mocked(requestPin).mockRejectedValueOnce({
      code: 'rate_limited', details: { retry_after_seconds: 480, reason: 'new_pin_required' },
    });
    await find('tag', 'form').onSubmit!({ preventDefault: noop });
    expect(find('role', 'alert').children).toContain('Too many wrong codes. You can ask for a new code from 14:30.');
    expect(session.startPin).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  } finally {
    now.mockRestore();
  }
});

test.each(['check', 'resend'] as const)('a locked PIN %s shows the time and disables resend', async (operation) => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 27, 14, 22).getTime());
  try {
    Object.assign(session, { phone: '+27294924995', pinMethod: 'phone', phoneChannel: 'sms' });
    phoneForm = <Pin />;
    const refusal = { code: 'rate_limited', details: { retry_after_seconds: 480, reason: 'new_pin_required' } };
    if (operation === 'check') {
      vi.mocked(createSession).mockRejectedValueOnce(refusal);
      find('autoComplete', 'one-time-code').onChange!({ target: { value: '123456' } });
      await find('tag', 'form').onSubmit!({ preventDefault: noop });
    } else {
      vi.mocked(requestPin).mockRejectedValueOnce(refusal);
      await find('children', en.signIn.resend).onClick!();
    }
    expect(find('role', 'alert').children).toContain('Too many wrong PINs. You can ask for a new PIN from 14:30.');
    expect(find('children', 'Send a new PIN in 8 min').disabled).toBe(true);
  } finally {
    now.mockRestore();
  }
});
