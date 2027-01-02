import { ApiError, getMe, keyPerRequest, me, type SocialProof } from '@jeeker/api-client';
import { en, errorText } from '@jeeker/i18n';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { BackHandler } from 'react-native';

import { apiBaseUrl } from '../config';
import { useSession } from '../session';
import { Body, Button, ErrorText, Screen, Title } from './ui';

/** S-03, after the right code. `token` is the new session: nobody is signed in with it until the person has chosen. */
export default function AddGoogle({ token, ticket, settings }: {
  token: string;
  ticket: SocialProof;
  /** From Settings: the account that asked. It stays signed in as it was, and `token` only adds Google. */
  settings?: { account: string; onDone: () => void };
}) {
  const router = useRouter();
  const { signIn } = useSession();
  const [keyFor] = useState(keyPerRequest);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);
  const [error, setError] = useState<string>();

  const done = useCallback(async () => {
    if (settings) return settings.onDone();
    setBusy(true);
    setError(undefined);
    try {
      await signIn(token);
      // Returns to `/`, so that no sign-in page stays below it.
      router.dismissTo('/');
    } catch (e) {
      setError(errorText((e as { code?: string }).code ?? 'unknown'));
      setBusy(false);
    }
  }, [settings, signIn, token, router]);

  // The code was right, so Android's Back is "Not now". While a request runs the page stays.
  useFocusEffect(useCallback(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) void done();
      return true;
    });
    return () => back.remove();
  }, [busy, done]));

  async function add() {
    setBusy(true);
    setError(undefined);
    try {
      const client = { baseUrl: apiBaseUrl, getToken: () => token, liveOnly: true };
      // On a dead connection Android waits for ever, and this page takes its Back while a request runs.
      const noAnswer = new Promise<never>((_, fail) => {
        setTimeout(() => fail(new ApiError(0, 'network_error', 'No answer in time.')), 20_000);
      });
      // The number or address may have moved to another account since the code was sent.
      if (settings && (await Promise.race([getMe(client), noAnswer])).id !== settings.account) {
        setRefused(true);
        setBusy(false);
        return;
      }
      await Promise.race([me.social.add(client, ticket, keyFor(ticket)), noAnswer]);
    } catch (e) {
      const { status, code } = e instanceof ApiError ? e : { status: 0, code: 'unknown' };
      if ([403, 409, 422].includes(status)) setRefused(true);
      else setError(errorText(code));
      setBusy(false);
      return;
    }
    await done();
  }

  return (
    <Screen scroll>
      <Title>{en.signIn.socialAddTitle}</Title>
      {refused ? (
        <>
          <ErrorText>{en.signIn.socialAddFailed}</ErrorText>
          <ErrorText>{error}</ErrorText>
          <Button label={en.signIn.verify} onPress={done} disabled={busy} />
        </>
      ) : (
        <>
          <Body>{en.signIn.socialAddBody}</Body>
          <ErrorText>{error}</ErrorText>
          <Button action="write" label={en.signIn.socialAdd} onPress={add} disabled={busy} />
          <Button quiet label={en.signIn.socialAddSkip} onPress={done} disabled={busy} />
        </>
      )}
    </Screen>
  );
}
