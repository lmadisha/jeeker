'use client';

import { en } from '@jeeker/i18n';
import { useRouter } from 'next/navigation';

import { useSession } from '../session';
import { Button } from './ui';

export default function SignOutButton() {
  const router = useRouter();
  const { signOut } = useSession();
  return <Button quiet label={en.signIn.signOut} onClick={() => { signOut(); router.replace('/'); }} />;
}
