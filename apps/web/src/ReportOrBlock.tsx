'use client';

import { ApiError, createReport, newIdempotencyKey } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, reportErrorText } from '@jeeker/i18n';
import { parseReportTarget, REPORT_DETAILS_MAX_CHARS, REPORT_REASONS, type ReportReason, type ReportTarget } from '@jeeker/shared';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useId, useRef, useState } from 'react';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Screen, text, TextArea, Title } from './signin/ui';

const t = en.reports;

export function ReportLink({ targetType, targetId }: ReportTarget) {
  return <Link href={{ pathname: '/report', query: { targetType, targetId } }} className="jk-btn" style={{
    ...text(type.button), display: 'inline-flex', alignItems: 'center', alignSelf: 'flex-start',
    minHeight: size.touchMin, color: c('link'),
  }}>{t.link}</Link>;
}

export function ReportForm({ targetType, targetId, token }: {
  targetType: unknown; targetId: unknown; token: string | null | undefined;
}) {
  const [reason, setReason] = useState<ReportReason>();
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string>();
  const retryKey = useRef<string | undefined>(undefined);
  const inFlight = useRef(false);
  const counter = useId();

  const target = parseReportTarget(targetType, targetId);
  const note = details.trim();
  const valid = !!reason && (reason !== 'other' || !!note);

  function edited() {
    retryKey.current = undefined;
    setError(undefined);
  }

  async function submit() {
    if (!token || !target || !reason || !valid || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError(undefined);
    try {
      retryKey.current ??= newIdempotencyKey();
      await createReport({ baseUrl: apiBaseUrl, getToken: () => token },
        { ...target, reason, ...(note && { details: note }) }, retryKey.current);
      setSent(true);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.code : 'unknown');
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return (
    <>
      <Title>{targetType === 'job' ? t.jobTitle : t.userTitle}</Title>
      {token === undefined ? <div role="status"><Body>{t.loading}</Body></div>
        : token === null ? <ErrorText>{t.signedOut}</ErrorText>
        : !target || error === 'not_found' ? <ErrorText>{t.missing}</ErrorText>
        : sent ? <div role="status"><Body>{t.thanks}</Body></div>
        : (
          <form style={{ display: 'grid', gap: space[4] }}
            onSubmit={(event) => { event.preventDefault(); void submit(); }}>
            <fieldset disabled={sending} style={{ border: 0, minWidth: 0, padding: 0, margin: 0 }}>
              <legend style={text(type.label)}>{t.reason}</legend>
              {REPORT_REASONS.map((value) => (
                <label key={value} style={{
                  ...text(type.body), display: 'flex', alignItems: 'center', gap: space[3], position: 'relative',
                  minHeight: size.touchMin, borderBottom: `1px solid ${c('interactiveBoundary')}`,
                }}>
                  <input type="radio" name={counter} value={value} checked={reason === value} className="jk-input"
                    onChange={() => { setReason(value); edited(); }}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', margin: 0, appearance: 'none' }} />
                  <span aria-hidden="true" style={{
                    display: 'grid', placeItems: 'center', flexShrink: 0, width: space[5], height: space[5],
                    borderRadius: radius.full, border: `1px solid ${c(reason === value ? 'action' : 'interactiveBoundary')}`,
                  }}>
                    {reason === value && <span style={{ width: space[2], height: space[2], borderRadius: radius.full, background: c('action') }} />}
                  </span>
                  {t.reasons[value]}
                </label>
              ))}
            </fieldset>
            <TextArea label={reason === 'other' ? t.detailsRequired : t.detailsOptional} value={details}
              disabled={sending} required={reason === 'other'} aria-describedby={counter}
              onChange={(event) => {
                setDetails([...event.target.value].slice(0, REPORT_DETAILS_MAX_CHARS).join(''));
                edited();
              }} />
            <div id={counter}><Body>{t.detailsLimit.replace('{count}', String([...details].length))
              .replace('{max}', String(REPORT_DETAILS_MAX_CHARS))}</Body></div>
            {error && <ErrorText>{reportErrorText(error)}</ErrorText>}
            <Button submit disabled={sending || !valid} label={sending ? t.sending : error ? t.retry : t.send} />
          </form>
        )}
    </>
  );
}

function ReportRoute() {
  const { token } = useSession();
  const params = useSearchParams();
  const targetType = params.get('targetType');
  const targetId = params.get('targetId');
  return <ReportForm key={JSON.stringify([targetType, targetId, token])}
    token={token} targetType={targetType} targetId={targetId} />;
}

export default function ReportOrBlock() {
  return (
    <Screen>
      <Button quiet label={t.back} onClick={() => history.back()} />
      <Suspense fallback={<div role="status"><Body>{t.loading}</Body></div>}>
        <ReportRoute />
      </Suspense>
    </Screen>
  );
}
