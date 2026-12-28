import { normaliseEmail, PIN_LENGTH, PIN_RESEND_WAIT_SECONDS, type MeResponse } from '@jeeker/shared';

import { canSendAgain, type RequestError } from './request-state';

export type EmailAccount = Pick<MeResponse, 'email' | 'email_verified' | 'suspended'> & Pick<Partial<MeResponse>, 'pendingEmail'>;
export type EmailMode = 'change' | 'verify';
type Operation = 'save' | 'verify';

interface State {
  account?: EmailAccount;
  step: 'address' | 'code';
  email: string;
  pin: string;
  busy: boolean;
  resendAt: number;
  error?: string;
}

export function emailEditor({ mode, initial, read, save, verify, newKey, requestError }: {
  mode: EmailMode;
  initial?: EmailAccount;
  read: () => Promise<EmailAccount>;
  save: (email: string, key: string) => Promise<EmailAccount>;
  verify: (pin: string, key: string) => Promise<EmailAccount>;
  newKey: () => string;
  requestError: (error: unknown) => RequestError;
}) {
  let state: State = {
    account: initial, step: stepFor(initial), email: initial?.pendingEmail ?? initial?.email ?? '',
    pin: '', busy: false, resendAt: 0,
  };
  const listeners = new Set<() => void>();
  let retry: { operation: Operation; value: string; key: string } | undefined;

  function stepFor(account?: EmailAccount) {
    return account?.pendingEmail || (mode === 'verify' && account?.email && !account.email_verified) ? 'code' : 'address';
  }

  function update(patch: Partial<State>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }

  async function load() {
    if (state.busy) return;
    update({ busy: true, error: undefined });
    try {
      const account = await read();
      update({ account, step: stepFor(account), email: account.pendingEmail ?? account.email ?? '' });
    } catch (failure) {
      update({ error: requestError(failure).code });
    } finally {
      update({ busy: false });
    }
  }

  async function submit(operation: Operation, value: string) {
    if (state.busy || !state.account || state.account.suspended) return false;
    const key = retry?.operation === operation && retry.value === value ? retry.key : newKey();
    update({ busy: true, error: undefined });
    try {
      const account = operation === 'save' ? await save(value, key) : await verify(value, key);
      retry = undefined;
      update({
        account, email: account.pendingEmail ?? account.email ?? '', pin: '', step: 'code',
        ...(operation === 'save' && { resendAt: Date.now() + PIN_RESEND_WAIT_SECONDS * 1000 }),
      });
      return operation === 'verify' && account.email_verified && !account.pendingEmail;
    } catch (failure) {
      const error = requestError(failure);
      retry = canSendAgain(error) ? { operation, value, key } : undefined;
      const reason = error.details?.reason;
      // A code limit sent nothing and can be an hour away, so it starts no resend countdown.
      const limit = reason === 'too_many_codes' || reason === 'sms_paused' ? reason : undefined;
      const wait = error.details?.retry_after_seconds;
      const resendWait = (operation === 'save' || reason === 'new_pin_required') && !limit && reason !== 'too_many_requests'
        && typeof wait === 'number'
        ? Date.now() + wait * 1000 : undefined;
      update({
        error: limit ?? (reason === 'new_pin_required' ? reason : error.code ?? 'unknown'),
        ...(resendWait !== undefined && { resendAt: resendWait }),
      });
      return false;
    } finally {
      update({ busy: false });
    }
  }

  return {
    snapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    load,
    setEmail: (email: string) => update({ email, error: undefined }),
    setPin: (pin: string) => update({ pin: pin.replace(/\D/g, '').slice(0, PIN_LENGTH), error: undefined }),
    change: () => update({ step: 'address', error: undefined, pin: '' }),
    save: () => {
      const email = normaliseEmail(state.email);
      if (!email) {
        update({ error: 'validation_failed' });
        return Promise.resolve(false);
      }
      return submit('save', email);
    },
    verify: () => state.pin.length === PIN_LENGTH ? submit('verify', state.pin) : Promise.resolve(false),
  };
}
