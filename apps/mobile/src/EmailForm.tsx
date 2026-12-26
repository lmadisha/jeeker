import { createEmailEditor, type ClientOptions } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { PIN_LENGTH, type MeResponse } from '@jeeker/shared';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { LoadingState, NotAllowedState, RequestState } from './components/ScreenState';
import { Body, Button, Field, Screen, Title } from './signin/ui';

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
  const submit = async () => {
    if (busy) return;
    if (await (codeStep ? editor.verify() : editor.save())) onDone();
  };
  const resend = async () => {
    if (busy || waiting) return;
    if (await editor.save()) onDone();
  };

  return <Screen scroll>
    <Title>{t.title}</Title>
    <Body>{t.receipts}</Body>
    {account?.pendingEmail && <Body>{t.pending}</Body>}
    {!account ? <RequestState loading={busy || !error} label={t.checking}
      error={error && { code: error, message: errorText(error) }} retry={editor.load} />
      : account.suspended ? <NotAllowedState message={en.accountSuspended.body} />
      : <>
        {codeStep ? <>
          <Body>{t.codeSent.replace('{email}', () => account.pendingEmail ?? account.email ?? '')}</Body>
          <Field label={t.code} keyboardType="number-pad" autoComplete="one-time-code" maxLength={PIN_LENGTH}
            value={pin} editable={!busy} onChangeText={editor.setPin} />
        </> : <Field label={t.address} keyboardType="email-address" autoComplete="email" autoCapitalize="none"
          autoCorrect={false} maxLength={254} value={email} editable={!busy} onChangeText={editor.setEmail} />}
        {busy && <LoadingState label={codeStep && pin.length === PIN_LENGTH ? t.verifying : t.sending} rows={1} />}
        {error && <RequestState error={{ code: error, message: error === 'validation_failed'
          ? t.invalidAddress : error === 'new_pin_required' ? t.newCodeRequired : errorText(error) }} />}
        <Button label={codeStep ? t.verify : t.send}
          disabled={busy || (codeStep ? pin.length !== PIN_LENGTH || error === 'new_pin_required' : !email.trim())}
          onPress={() => void submit()} />
        {codeStep && <>
          {waiting && <Body>{t.resendWait}</Body>}
          <Button quiet label={state.resendAt ? t.resend : t.send} disabled={busy || waiting} onPress={() => void resend()} />
          <Button quiet label={t.change} disabled={busy} onPress={editor.change} />
          <Button quiet label={t.later} disabled={busy} onPress={onDone} />
        </>}
      </>}
    {onBack && <Button quiet label={backLabel} disabled={busy} onPress={onBack} />}
  </Screen>;
}
