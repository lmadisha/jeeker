import { ApiError } from '@jeeker/api-client';
import { errorText, en } from '@jeeker/i18n';
import { useState } from 'react';

import { useSession } from '../session';
import { Button, ErrorText } from './ui';

/** Signing out needs no navigation: `/` shows Welcome, and `PageGuard` sends every other page there. */
export default function SignOutButton() {
  const { signOut } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string>();

  async function leave() {
    setSigningOut(true);
    setError(undefined);
    try {
      await signOut();
    } catch (e) {
      setError(e instanceof ApiError && (e.code === 'network_error' || e.code === 'rate_limited') ? errorText(e.code) : en.push.signOutFailed);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <>
      <ErrorText>{error}</ErrorText>
      <Button quiet label={signingOut ? en.push.signingOut : en.signIn.signOut} disabled={signingOut} onPress={() => void leave()} />
    </>
  );
}
