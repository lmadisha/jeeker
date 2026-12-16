import { ApiError, newIdempotencyKey, sendTestPush } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { PUSH_TEST_COOLDOWN_SECONDS } from '@jeeker/shared';
import { Redirect, useRouter } from 'expo-router';
import { useRef, useState } from 'react';

import { LoadingState } from '../src/components/ScreenState';
import { apiBaseUrl } from '../src/config';
import { useSession } from '../src/session';
import { Body, Button, ErrorText, Screen, Title } from '../src/signin/ui';

export default function Account() {
  const router = useRouter();
  const { token, pushPending } = useSession();
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const pending = useRef(false);
  const key = useRef<string | undefined>(undefined);

  if (token === undefined) return <Screen><LoadingState label={en.push.loading} /></Screen>;
  if (!token) return <Redirect href="/" />;
  const session = token;

  async function send() {
    if (pending.current) return;
    pending.current = true;
    setSending(true);
    setMessage(undefined);
    setProblem(undefined);
    key.current ??= newIdempotencyKey();
    try {
      const { sent } = await sendTestPush({ baseUrl: apiBaseUrl, getToken: () => session }, key.current);
      setMessage(sent === 0 ? en.push.noneSent : en.push.accepted.replace('{count}', String(sent)));
      key.current = undefined;
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'unknown';
      if (code !== 'network_error') key.current = undefined;
      if (error instanceof ApiError && code === 'rate_limited') {
        const seconds = error.details?.retry_after_seconds ?? PUSH_TEST_COOLDOWN_SECONDS;
        setProblem(en.push.cooldown.replace('{seconds}', String(seconds)));
      } else {
        setProblem(errorText(code));
      }
    } finally {
      setSending(false);
      pending.current = false;
    }
  }

  return (
    <Screen scroll>
      <Title>{en.push.account}</Title>
      <Button action="write" label={sending ? en.push.sending : en.push.sendTest} disabled={sending || pushPending} onPress={() => void send()} />
      {pushPending && <Body>{en.push.registering}</Body>}
      {message && <Body live>{message}</Body>}
      <ErrorText>{problem}</ErrorText>
      <Button quiet label={en.settings.title} onPress={() => router.push('/settings')} />
      <Button quiet label={en.help.title} onPress={() => router.push('/help')} />
      <Button quiet label={en.push.back} onPress={() => router.replace('/')} />
    </Screen>
  );
}
