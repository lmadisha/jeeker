import { radius, size, space } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { useSyncExternalStore, type ReactNode } from 'react';

import { apiUnreachable, requestState, subscribeToApiReachability } from '../../../packages/api-client/src';

const t = en.screenState;

export function LoadingState({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status">
      <p>{label}</p>
      <div aria-busy="true" aria-hidden="true" style={{ display: 'grid', gap: space[3] }}>
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} style={{ minHeight: size.controlMd, padding: space[3], borderRadius: radius.md, background: 'var(--surface)' }}>
            <div style={{ height: space[3], width: '40%', borderRadius: radius.full, background: 'var(--border)' }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function EmptyState({ message, action }: { message: string; action?: ReactNode }) {
  return <div><p role="status">{message}</p>{action}</div>;
}

export function OfflineState({ retry, request }: { retry?: () => void; request?: boolean }) {
  return (
    <div style={{ padding: space[3], background: 'var(--surface)' }}>
      <p role={request ? 'alert' : 'status'}>{t.offline}</p>
      {retry && <button type="button" onClick={() => retry()}>{t.retry}</button>}
    </div>
  );
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return <div><p role="alert">{message}</p>{retry && <button type="button" onClick={() => retry()}>{t.retry}</button>}</div>;
}

export function NotAllowedState({ message, onExit, exitLabel }: { message: string; onExit?: () => void; exitLabel?: string }) {
  return (
    <div>
      <div role="alert"><p>{message}</p><p>{t.staffAccess}</p></div>
      {onExit && <button type="button" onClick={onExit}>{exitLabel}</button>}
    </div>
  );
}

/** Staff-facing text for a failed request: no connection and too many requests have their own. */
export function requestFailure({ status }: { status?: number }, fallback: string): string {
  if (status === 0) return en.admin.offline;
  return status === 429 ? errorText('rate_limited') : fallback;
}

export function RequestState({ error, loading, retry, onExit, exitLabel }: {
  error?: { status?: number; code?: string; message?: string };
  loading: string;
  retry?: () => void;
  onExit?: () => void;
  exitLabel?: string;
}) {
  switch (requestState({ error, loading: true })) {
    case 'notAllowed': return <NotAllowedState message={error?.message ?? t.notAllowed} onExit={onExit} exitLabel={exitLabel} />;
    case 'offline': return <OfflineState retry={retry} request />;
    case 'error': return <ErrorState message={requestFailure(error!, error?.message ?? t.error)} retry={retry} />;
    default: return <LoadingState label={loading} />;
  }
}

function subscribe(listener: () => void) {
  const unsubscribe = subscribeToApiReachability(listener);
  window.addEventListener('offline', listener);
  window.addEventListener('online', listener);
  return () => {
    unsubscribe();
    window.removeEventListener('offline', listener);
    window.removeEventListener('online', listener);
  };
}

export function ConnectionNotice() {
  const offline = useSyncExternalStore(subscribe, () => !navigator.onLine || apiUnreachable(), () => false);
  return offline ? <OfflineState /> : null;
}
