import { ApiError, socialProviders, type SocialProof } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, Text } from 'react-native';

import googleG from '../../assets/google-g.png';
import { LoadingState } from '../components/ScreenState';
import { apiBaseUrl } from '../config';
import { useOffline } from '../connectivity';
import { askGoogle, cancelGoogle, hasGoogleSignIn, newAttempt } from './google';
import { ErrorText, useTheme } from './ui';

/** Whether this app and the API offer Google. undefined until the API has answered. */
export function useGoogleOffered() {
  const offline = useOffline();
  const [offered, setOffered] = useState<boolean | undefined>(hasGoogleSignIn ? undefined : false);
  useEffect(() => {
    if (!hasGoogleSignIn || offline) return;
    socialProviders({ baseUrl: apiBaseUrl })
      .then(({ providers }) => setOffered(providers.includes('google')))
      // Without a connection it stays open, and is asked again when the app is online.
      .catch((e) => { if (!(e instanceof ApiError && e.code === 'network_error')) setOffered(false); });
  }, [offline]);
  return offered;
}

/** Continue with Google (S-01, S-16), built to Google's button rules. Nothing where Google is not offered. */
export default function GoogleButton({ offered, adding, disabled, onProof }: {
  offered?: boolean;
  /** A signed-in account adds Google. */
  adding?: boolean;
  disabled?: boolean;
  onProof: (proof: SocialProof, current: () => boolean) => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string>();
  const { colours } = useTheme();

  // The attempt ends when the page is left or another lies over it. Google's own dialog does neither.
  useFocusEffect(useCallback(() => () => {
    cancelGoogle();
    setBusy(false);
    setFinishing(false);
    setError(undefined);
  }, []));

  if (offered === false) return null;

  async function start() {
    const current = newAttempt();
    const notAdded = adding ? en.settings.google.notAdded : undefined;
    setBusy(true);
    setError(undefined);
    try {
      const proof = await askGoogle(current, () => setFinishing(true));
      if (proof === 'cancelled') setError(notAdded ?? en.signIn.socialCancelled);
      else if (proof) await onProof(proof, current);
    } catch (e) {
      if (!current()) return;
      setError(e instanceof ApiError && e.code === 'network_error' ? errorText(e.code) : notAdded ?? en.signIn.socialFailed);
    }
    if (!current()) return;
    setBusy(false);
    setFinishing(false);
  }

  const inactive = !offered || busy || !!disabled;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={en.signIn.continueGoogle}
        accessibilityState={{ disabled: inactive }}
        // It keeps its place until we know, so that nothing jumps.
        accessibilityElementsHidden={!offered}
        importantForAccessibility={offered ? 'auto' : 'no-hide-descendants'}
        disabled={inactive}
        onPress={start}
        style={({ pressed }) => ({
          opacity: offered ? 1 : 0,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space[3],
          minHeight: size.controlLg,
          borderRadius: radius.full,
          borderWidth: 1,
          borderColor: colours.googleStroke,
          paddingHorizontal: space[6],
          paddingVertical: space[2],
          backgroundColor: pressed ? colours.surface : colours.googleFill,
        })}
      >
        <Image source={googleG} style={{ width: space[5], height: space[5] }} />
        <Text style={{ ...type.button, fontFamily: fontFamily.text, color: colours.googleText, flexShrink: 1, textAlign: 'center' }}>
          {en.signIn.continueGoogle}
        </Text>
      </Pressable>
      {finishing && <LoadingState label={en.signIn.socialFinishing} rows={1} />}
      <ErrorText>{error}</ErrorText>
    </>
  );
}
