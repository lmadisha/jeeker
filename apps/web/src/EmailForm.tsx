'use client';

import { createEmailEditor, type ClientOptions } from '@jeeker/api-client';
import { space } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { PIN_LENGTH, type MeResponse } from '@jeeker/shared';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { LoadingState, NotAllowedState, RequestState } from './components/ScreenState';
import { Body, Button, Field, Screen, Title } from './signin/ui';
import { useConnectionState } from './connectivity';

const t = en.email;

export function EmailForm({ client, mode = 'verify', initial, onDone, onBack, backLabel = en.settings.back }: {
  client: ClientOptions;
  mode?: 'change' | 'verify';
  initial?: MeResponse;
  onDone: () => void;
  onBack?: () => void;
  backLabel?: string;
}) {
  const editor = useMemo(() => createEmailEditor(client, mode, initial), [client, initial, mode]);
  const state = useSyncExternalStore(editor.subscribe, editor.snapshot, editor.snapshot);
  const [waiting, setWaiting] = useState(false);
  const connection = useConnectionState();

  useEffect(() => { if (!initial) void editor.load(); }, [editor, initial]);
  useEffect(() => {
    const delay = state.resendAt - Date.now();
    setWaiting(delay > 0);
    if (delay > 0) {
      const timer = setTimeout(() => setWaiting(false), delay);
      return () => clearTimeout(timer);
    }
  }, [state.resendAt]);

  const { account, busy, email, error, pin, step } = state;
  const codeStep = step === 'code';
  const disabled = busy || connection === 'offline';
  const submit = async () => {
    if (disabled) return;
    if (await (codeStep ? editor.verify() : editor.save())) onDone();
  };
  const resend = async () => {
    if (disabled || waiting) return;
    if (await editor.save()) onDone();
  };

  return <Screen>
    <Title>{t.title}</Title>
    <Body>{t.receipts}</Body>
    {account?.pendingEmail && <Body>{t.pending}</Body>}
    {!account ? <RequestState loading={busy || !error} label={t.checking}
      error={error && { code: error, message: errorText(error) }} retry={editor.load} />
      : account.suspended ? <NotAllowedState message={en.accountSuspended.body} />
      : <form style={{ display: 'grid', gap: space[3] }}
          onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        {codeStep ? <>
          <Body>{t.codeSent.replace('{email}', () => account.pendingEmail ?? account.email ?? '')}</Body>
          <Field label={t.code} inputMode="numeric" autoComplete="one-time-code" maxLength={PIN_LENGTH}
            value={pin} disabled={busy} onChange={(event) => editor.setPin(event.target.value)} />
        </> : <Field label={t.address} type="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
          maxLength={254} value={email} disabled={busy} onChange={(event) => editor.setEmail(event.target.value)} />}
        {busy && <LoadingState label={codeStep && pin.length === PIN_LENGTH ? t.verifying : t.sending} rows={1} />}
        {connection === 'offline' || error === 'network_error'
          ? <RequestState error="network_error" />
          : error && <RequestState error={{ code: error, message: error === 'validation_failed'
            ? t.invalidAddress : error === 'new_pin_required' ? t.newCodeRequired : errorText(error) }} />}
        <Button submit label={codeStep ? t.verify : t.send}
          disabled={disabled || (codeStep ? pin.length !== PIN_LENGTH || error === 'new_pin_required' : !email.trim())} />
        {codeStep && <>
          {waiting && <Body>{t.resendWait}</Body>}
          <Button quiet label={state.resendAt ? t.resend : t.send} disabled={disabled || waiting}
            onClick={() => void resend()} />
          <Button quiet label={t.change} disabled={busy} onClick={editor.change} />
          <Button quiet label={t.later} disabled={busy} onClick={onDone} />
        </>}
      </form>}
    {onBack && <Button quiet label={backLabel} disabled={busy} onClick={onBack} />}
  </Screen>;
}
