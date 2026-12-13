'use client';

import { en } from '@jeeker/i18n';

import { NotAllowedState } from './components/ScreenState';

export function NotVerified() {
  const { title, body, action } = en.notVerified;
  return <NotAllowedState title={title} message={body} href="/verify-id" label={action} />;
}
