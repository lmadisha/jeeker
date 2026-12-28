'use client';

import { ApiError, listMyApplications, newIdempotencyKey, withdrawApplication } from '@jeeker/api-client';
import { size, space, type } from '@jeeker/design-tokens';
import { en, myApplicationsErrorText } from '@jeeker/i18n';
import { APPLICATION_STATUSES, formatJobStart, myApplicationHref, type MyApplication } from '@jeeker/shared';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import PageLink from './components/PageLink';
import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, Title } from './signin/ui';

const t = en.myApplications;

function Applications({ token }: { token: string }) {
  const [rows, setRows] = useState<MyApplication[]>();
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState<string | ApiError>();
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [selected, setSelected] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const keys = useRef(new Map<string, string>());
  const inFlight = useRef(false);
  const confirmation = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    listMyApplications({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      (list) => { if (active) setRows(list); },
      (error: unknown) => {
        if (active) setLoadError(error instanceof ApiError ? error : t.loadFailed);
      },
    );
    return () => { active = false; };
  }, [attempt, token]);

  useEffect(() => { confirmation.current?.focus(); }, [selected]);

  function reload() {
    setRows(undefined);
    setLoadError(undefined);
    setAttempt((value) => value + 1);
  }

  async function confirm(id: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setActionError(undefined);
    const key = keys.current.get(id) ?? newIdempotencyKey();
    keys.current.set(id, key);
    try {
      const saved = await withdrawApplication({ baseUrl: apiBaseUrl, getToken: () => token }, id, key);
      setRows((list) => list?.map((row) => row.id === saved.id ? { ...row, status: saved.status } : row));
      keys.current.delete(id);
      setSelected(undefined);
      setFeedback({ text: t.withdrawn });
    } catch (error) {
      const code = error instanceof ApiError ? error.code : '';
      const message = error instanceof ApiError && code !== 'network_error' && code !== 'rate_limited' ? error.message : myApplicationsErrorText(code, t.withdrawFailed);
      if (code === 'already_hired' || code === 'not_pending' || code === 'booking_pending') {
        keys.current.delete(id);
        setSelected(undefined);
        setFeedback({ text: message, error: true });
        reload();
      } else setActionError(message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      {feedback?.error ? <ErrorText>{feedback.text}</ErrorText> : <div role="status">{feedback?.text}</div>}
      {loadError ? (
        <RequestState error={loadError} fallback={t.loadFailed} retry={reload}
          prerequisite={{ href: '/choose-role', label: en.screenState.chooseRole, message: en.screenState.workerRoleRequired }} />
      ) : !rows ? <LoadingState label={t.loading} /> : !rows.length ? <EmptyState message={t.empty} action={<Link href="/browse" className="jk-btn" style={{ display: 'inline-grid', alignItems: 'center', minHeight: size.touchMin, color: c('link') }}>{en.screenState.browseJobs}</Link>} /> :
        APPLICATION_STATUSES.map((status) => {
          const group = rows.filter((row) => row.status === status);
          if (!group.length) return null;
          return (
            <section key={status} aria-labelledby={`applications-${status}`}>
              <h2 id={`applications-${status}`} style={{ ...text(type.title2), margin: 0 }}>{t.groups[status]}</h2>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                {group.map((row) => {
                  const { id, job, note } = row;
                  const href = myApplicationHref(row, Date.now());
                  return (
                  <li key={id} style={{ borderBottom: `1px solid ${c('border')}`, paddingBlock: space[3] }}>
                    {href ? (
                      <Link href={href}
                        style={{ ...text(type.bodyLg), display: 'flex', alignItems: 'center', minHeight: size.touchMin, color: c('link') }}>
                        {job.title}
                      </Link>
                    ) : <p style={{ ...text(type.bodyLg), margin: 0 }}>{job.title}</p>}
                    <Body>{[formatJobStart(job.starts_at), job.area].filter(Boolean).join(' · ')}</Body>
                    {note && <Body>{note}</Body>}
                    {status === 'pending' && (selected === id ? (
                      <div ref={confirmation} tabIndex={-1} role="group" aria-labelledby={`withdraw-${id}`}
                        style={{ display: 'flex', flexDirection: 'column', gap: space[2], marginTop: space[3] }}>
                        <p id={`withdraw-${id}`} style={{ margin: 0 }}>{t.confirm.replace('{job}', job.title)}</p>
                        <ErrorText>{actionError}</ErrorText>
                        <Button action="write" label={busy ? t.withdrawing : t.confirmWithdraw} disabled={busy} onClick={() => void confirm(id)} />
                        <Button quiet label={t.keep} disabled={busy} onClick={() => setSelected(undefined)} />
                      </div>
                    ) : (
                      <Button action="write" quiet label={t.withdraw} accessibleLabel={t.withdrawJob.replace('{job}', job.title)}
                        disabled={selected !== undefined} onClick={() => {
                          setFeedback(undefined);
                          setActionError(undefined);
                          setSelected(id);
                        }} />
                    ))}
                  </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
    </>
  );
}

export default function MyApplications() {
  const { token } = useSession();
  return (
    <Screen>
      <PageLink href="/profile" />
      <Title>{t.title}</Title>
      {token === undefined ? <LoadingState label={en.signIn.loadingSession} /> :
        token ? <Applications key={token} token={token} /> : <Body>{en.errors.unauthenticated}</Body>}
    </Screen>
  );
}
