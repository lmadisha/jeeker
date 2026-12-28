'use client';

import { accountPrerequisite, getMe, requestState, type RequestError } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import Link from 'next/link';
import { type ReactNode } from 'react';

import { apiBaseUrl } from '../config';
import { useConnectionState } from '../connectivity';
import { Body, Button, c, ErrorText, text } from '../signin/ui';

import { OfflineWriteNotice } from '../offline-writes';
import { useOptionalOfflineQueue } from '../session';

const t = en.screenState;

export function LoadingState({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status">
      <Body>{label}</Body>
      <div aria-busy="true" aria-hidden="true" style={{ display: 'grid', gap: space[3], marginTop: space[3] }}>
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} style={{ minHeight: size.controlMd, borderRadius: radius.md, background: c('surface'), padding: space[3] }}>
            <div style={{ width: '40%', height: space[3], borderRadius: radius.full, background: c('borderStrong') }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function EmptyState({ message, action }: { message: string; action?: ReactNode }) {
  return <div><div role="status"><Body>{message}</Body></div>{action}</div>;
}

export function OfflineState({ retry, message = t.offline }: { retry?: () => void; message?: string }) {
  return (
    <div style={{ background: c('surface'), padding: space[3], borderRadius: radius.md, fontFamily: fontFamily.textWeb }}>
      <div role="status"><Body>{message}</Body></div>
      {retry && <Button label={t.retry} quiet onClick={() => retry()} />}
    </div>
  );
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return <div style={{ background: c('errorSurface'), borderRadius: radius.md, padding: space[3] }}>
    <ErrorText>{message}</ErrorText>{retry && <Button quiet label={t.retry} onClick={() => retry()} />}
  </div>;
}

export function NotAllowedState({ id, title = t.notAllowed, message, href, label, retry, retryLabel = t.checkAgain }: {
  /** For the title and message, to describe a field. */
  id?: string; title?: string; message: string; href?: string; label?: string; retry?: () => void; retryLabel?: string;
}) {
  return (
    <div style={{ display: 'grid', gap: space[3] }}>
      <div id={id} role="alert">
        <h2 style={{ ...text(type.title2), margin: 0 }}>{title}</h2>
        <Body>{message}</Body>
      </div>
      {href && label && <Link href={href} className="jk-btn jk-btn-primary" style={{
        ...text(type.button), display: 'grid', placeItems: 'center', minHeight: size.controlLg,
        borderRadius: radius.full, color: c('onAction'), backgroundColor: c('action'),
      }}>{label}</Link>}
      {!href && retry && <Button quiet label={retryLabel} onClick={() => retry()} />}
    </div>
  );
}

export function RequestState({ error: failure, loading, empty, retry, label, emptyAction, fallback, prerequisite }: {
  error?: RequestError | string;
  loading?: boolean;
  empty?: string;
  retry?: () => void;
  label?: string;
  emptyAction?: ReactNode;
  fallback?: string;
  prerequisite?: { href: string; label: string; message?: string };
}) {
  const error = typeof failure === 'string' ? { code: failure } : failure;
  switch (requestState({ error, loading, empty: !!empty })) {
    case 'loading': return <LoadingState label={label ?? en.startupLoading} />;
    case 'empty': return <EmptyState message={empty!} action={emptyAction} />;
    case 'offline': return <OfflineState retry={retry} />;
    case 'error': return <ErrorState message={error?.code === 'email_unavailable' || error?.code === 'rate_limited' ? errorText(error.code)
      : error?.message || fallback || (error?.code ? errorText(error.code) : t.error)} retry={retry} />;
    case 'notAllowed': {
      const account = error && accountPrerequisite(error);
      const action = account === 'verifyId' ? { href: '/verify-id', label: en.notVerified.action }
        : account === 'basicDetails' ? { href: '/basic-details', label: t.basicDetails }
        : account === 'email' ? { href: '/email?from=action', label: en.email.verify }
        : account === 'workerEmail' || error?.code === 'account_suspended' ? undefined : prerequisite;
      const message = account === 'verifyId' ? en.notVerified.body
        : account === 'basicDetails' ? t.basicDetailsRequired
          : account === 'email' ? en.errors.email_unverified
          : account === 'workerEmail' ? en.email.workerUnverified
          : (action && 'message' in action ? action.message : undefined) || error?.message || fallback || t.notAllowed;
      return <NotAllowedState message={message} title={account === 'verifyId' ? en.notVerified.title : undefined} {...action} retry={retry} />;
    }
    default: return null;
  }
}

export function ConnectionNotice() {
  const connection = useConnectionState();
  const offlineQueue = useOptionalOfflineQueue();
  const retry = connection === 'unreachable' ? () => {
    void getMe({ baseUrl: apiBaseUrl, getToken: () => null, liveOnly: true }).catch(() => {});
  } : undefined;
  return <>
    {connection !== 'online' && <OfflineState message={t.offlineBanner} retry={retry} />}
    <OfflineWriteNotice queue={offlineQueue} />
  </>;
}
