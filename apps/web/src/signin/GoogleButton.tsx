'use client';

import { ApiError, socialProviders } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { useEffect, useRef, useState } from 'react';

import { apiBaseUrl } from '../config';
import { startGoogle } from './google';
import { c, ErrorText, text } from './ui';

/** Continue with Google (S-01), built to Google's button rules. Nothing where the API does not offer Google. */
export default function GoogleButton() {
  /** undefined until the API has answered. */
  const [offered, setOffered] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    socialProviders({ baseUrl: apiBaseUrl })
      .then(({ providers }) => setOffered(providers.includes('google')))
      .catch(() => setOffered(false));
    // Back on Google's page brings this page out of the browser's memory, as it was left.
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) setBusy(false); };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      mounted.current = false;
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  if (offered === false) return null;

  async function start() {
    setBusy(true);
    setError(undefined);
    try {
      const url = await startGoogle();
      // On a slow connection the person may have gone on by phone or email.
      if (mounted.current) window.location.assign(url);
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'network_error' ? errorText(e.code) : en.signIn.socialFailed);
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="jk-btn" onClick={start} disabled={busy}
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
