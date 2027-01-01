'use client';

import { ApiError, socialProviders } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { useEffect, useState } from 'react';

import { apiBaseUrl } from '../config';
import { cancelGoogle, startGoogle } from './google';
import { c, ErrorText, text } from './ui';

/** Whether the API offers Google. undefined until it has answered. */
export function useGoogleOffered() {
  const [offered, setOffered] = useState<boolean>();
  useEffect(() => {
    socialProviders({ baseUrl: apiBaseUrl })
      .then(({ providers }) => setOffered(providers.includes('google')))
      .catch(() => setOffered(false));
  }, []);
  return offered;
}

/** Continue with Google (S-01, S-16), built to Google's button rules. Nothing where the API does not offer Google. */
export default function GoogleButton({ offered, account, disabled }: {
  offered?: boolean;
  /** The signed-in account that adds Google. */
  account?: string;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    // Back on Google's page brings this page out of the browser's memory, as it was left.
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      cancelGoogle();
      setBusy(false);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      cancelGoogle();
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  if (offered === false) return null;

  async function start() {
    setBusy(true);
    setError(undefined);
    try {
      await startGoogle(account);
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'network_error' ? errorText(e.code) : en.signIn.socialFailed);
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="jk-btn" onClick={start} disabled={busy || disabled}
        style={{
          ...text(type.button),
          fontFamily: `"Google Sans", ${fontFamily.textWeb}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space[3],
          minHeight: size.controlLg,
          borderRadius: radius.full,
          border: `1px solid ${c('googleStroke')}`,
          padding: `${space[2]}px ${space[6]}px`,
          color: c('googleText'),
          backgroundColor: c('googleFill'),
          // It keeps its place until we know, so that nothing jumps.
          visibility: offered ? undefined : 'hidden',
        }}>
        <img src="/google-g.png" alt="" width={space[5]} height={space[5]} />
        {en.signIn.continueGoogle}
      </button>
      <ErrorText>{error}</ErrorText>
    </>
  );
}
