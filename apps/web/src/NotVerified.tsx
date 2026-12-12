'use client';

import { radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import Link from 'next/link';

import { Body, c, text } from './signin/ui';

const t = en.notVerified;

/** The "Not allowed yet" state for an `id_not_verified` refusal. Links straight to S-06. */
export function NotVerified() {
  return (
    <div role="alert" style={{ display: 'flex', flexDirection: 'column', gap: space[3] }}>
      <h2 style={{ ...text(type.title2), margin: 0 }}>{t.title}</h2>
      <Body>{t.body}</Body>
      <Link
        href="/verify-id"
        className="jk-btn jk-btn-primary"
        style={{
          ...text(type.button),
          display: 'grid',
          placeItems: 'center',
          minHeight: size.controlLg,
          borderRadius: radius.full,
          color: c('onAction'),
          backgroundColor: c('action'),
        }}
      >
        {t.action}
      </Link>
    </div>
  );
}
