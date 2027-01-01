'use client';

import { en } from '@jeeker/i18n';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { useSession } from '../session';
import { cancelGoogle } from './google';
import GoogleButton, { useGoogleOffered } from './GoogleButton';
import { Body, Button, Screen, Title } from './ui';

/** W-equivalent of S-01. With a ticket from Google it is the "One more step" page. */
export default function Welcome() {
  const router = useRouter();
  const { socialTicket, setSocialTicket } = useSession();
  const offered = useGoogleOffered();
  const heading = useRef<HTMLDivElement>(null);
  const skipped = useRef(false);

  // The page changes in place, so the focus goes to its new title.
  useEffect(() => {
    if (skipped.current && !socialTicket) heading.current?.focus();
  }, [socialTicket]);

  function go(path: string) {
    cancelGoogle();
    router.push(path);
  }

  return (
    <Screen>
      <div tabIndex={-1} ref={heading}><Title>{socialTicket ? en.signIn.socialLinkTitle : en.signIn.welcomeTitle}</Title></div>
      <Body>{socialTicket ? en.signIn.socialLinkBody : en.signIn.welcomeBody}</Body>
      <Button label={en.signIn.continuePhone} onClick={() => go('/phone')} />
      {!socialTicket && <GoogleButton offered={offered} />}
      <Button quiet label={en.signIn.continueEmail} onClick={() => go('/sign-in-email')} />
      {socialTicket && (
        <Button quiet label={en.signIn.socialLinkSkip} onClick={() => { skipped.current = true; setSocialTicket(); }} />
      )}
    </Screen>
  );
}
