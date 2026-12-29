import { en } from '@jeeker/i18n';
import { useEffect, useRef, useState } from 'react';

import {
  ApiError, closeSupportRequest, listSupportRequests, newIdempotencyKey, type ClientOptions,
} from '../../../packages/api-client/src';
import type { SupportRequest } from '../../../packages/shared/src';
import type { AdminLevel } from '../../../packages/shared/src';
import { EmptyState, ErrorState, OfflineState, requestFailure, RequestState } from './ScreenState';
import { Users } from './Users';

const t = en.help.staff;

export function SupportRequests({ options, selfId, adminLevel, onBack, onExit }: {
  options: ClientOptions & { getToken: () => string }; selfId: string; adminLevel: AdminLevel; onBack: () => void; onExit: (message?: string) => void;
}) {
  const [items, setItems] = useState<SupportRequest[]>();
  const [readError, setReadError] = useState<ApiError | { message: string }>();
  const [writeError, setWriteError] = useState<ApiError | { message: string }>();
  const [revision, setRevision] = useState(0);
  const [closing, setClosing] = useState<string>();
  const [viewingUser, setViewingUser] = useState<string>();
  const inFlight = useRef(false);
  const keys = useRef(new Map<string, string>());

  useEffect(() => {
    let active = true;
    void listSupportRequests(options).then(({ requests }) => {
      if (active) setItems(requests);
    }).catch((failure: unknown) => {
      if (!active) return;
      if (failure instanceof ApiError && failure.status === 401) onExit(en.admin.expired);
      else setReadError(failure instanceof ApiError ? failure : { message: t.loadError });
    });
    return () => { active = false; };
  }, [options, revision, onExit]);

  async function close(id: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setClosing(id);
    setWriteError(undefined);
    const key = keys.current.get(id) ?? newIdempotencyKey();
    keys.current.set(id, key);
    try {
      const { request } = await closeSupportRequest(options, id, key);
      keys.current.delete(id);
      setItems((current) => current?.map((item) => item.id === id ? request : item)
        .sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open') || a.createdAt.localeCompare(b.createdAt)));
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) onExit(en.admin.expired);
      else setWriteError(failure instanceof ApiError ? failure : { message: t.closeError });
    } finally {
      setClosing(undefined);
      inFlight.current = false;
    }
  }

  if (viewingUser) return <Users options={options} selfId={selfId} adminLevel={adminLevel} initialId={viewingUser} backLabel={t.backToRequests}
    onBack={() => setViewingUser(undefined)} onExit={onExit} />;

  return <section className="console-overview" aria-labelledby="support-title">
    <h1 id="support-title">{t.title}</h1>
    <button type="button" disabled={!!closing} onClick={onBack}>{t.back}</button>
    {writeError instanceof ApiError && writeError.status === 0 ? <OfflineState request /> : writeError && <ErrorState message={requestFailure(writeError instanceof ApiError ? writeError : {}, t.closeError)} />}
    {items ? items.length ? <ul className="console-list">
      {items.map((item) => <li className="console-panel" key={item.id} style={{ overflowWrap: 'anywhere' }}>
        <h2>{en.help.categories[item.category]}</h2>
        <p>{item.status === 'open' ? t.open : t.closed}</p>
        <p style={{ whiteSpace: 'pre-wrap' }}>{item.message}</p>
        <p>{t.submitted.replace('{date}', new Date(item.createdAt).toLocaleString())}</p>
        <button type="button" onClick={() => setViewingUser(item.userId)}>{t.viewSender}</button>
        {item.bookingId && <p>{t.booking.replace('{id}', item.bookingId)}</p>}
        {item.status === 'open' && item.userId !== selfId && (
          <button type="button" className="console-primary" disabled={!!closing} onClick={() => void close(item.id)}>
            {closing === item.id ? t.closing : t.close}
          </button>
        )}
      </li>)}
    </ul> : <EmptyState message={t.empty} /> : (
      <RequestState error={readError} loading={t.loading} onExit={onBack} exitLabel={t.back}
        retry={() => { setReadError(undefined); setRevision((count) => count + 1); }} />
    )}
  </section>;
}
