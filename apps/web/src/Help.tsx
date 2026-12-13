'use client';

import { ApiError, newIdempotencyKey, submitSupportRequest } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, supportFaq } from '@jeeker/i18n';
import {
  AUTO_RELEASE_HOURS, CANCELLATION, FEE_RATE_BPS, SUPPORT_CATEGORIES, SUPPORT_MESSAGE_MAX_LENGTH,
  type SupportCategory, validSupportMessage,
} from '@jeeker/shared';
import Link from 'next/link';
import { useRef, useState, useSyncExternalStore } from 'react';

import { ErrorState, LoadingState, NotAllowedState, OfflineState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, c, fieldSurface, Screen, text, TextArea, Title } from './signin/ui';

const t = en.help;
const faq = supportFaq({ ...CANCELLATION, feePercent: FEE_RATE_BPS / 100, autoReleaseHours: AUTO_RELEASE_HOURS });
const messageError = t.messageError.replace('{max}', String(SUPPORT_MESSAGE_MAX_LENGTH));
const headingStyle = { ...text(type.title2), margin: 0 };

function subscribeToBrowserNetwork(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

function SupportForm({ token }: { token: string }) {
  const offline = useSyncExternalStore(subscribeToBrowserNetwork, () => !navigator.onLine, () => false);
  const [category, setCategory] = useState<SupportCategory | ''>('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [invalid, setInvalid] = useState<'category' | 'message'>();
  const [error, setError] = useState<ApiError | { code: string }>();
  const key = useRef<string | undefined>(undefined);
  const pending = useRef(false);

  function edited() {
    key.current = undefined;
    setError(undefined);
    setInvalid(undefined);
  }

  async function submit() {
    if (pending.current || offline) return;
    if (!category) return setInvalid('category');
    if (!validSupportMessage(message)) return setInvalid('message');
    pending.current = true;
    setSending(true);
    setInvalid(undefined);
    setError(undefined);
    key.current ??= newIdempotencyKey();
    try {
      await submitSupportRequest({ baseUrl: apiBaseUrl, getToken: () => token }, { category, message: message.trim() }, key.current);
      setSent(true);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure : { code: 'unknown' });
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  if (sent) return <>
    <div role="status"><Body>{t.sent}</Body></div>
    <Button quiet label={t.another} onClick={() => {
      setSent(false);
      setCategory('');
      setMessage('');
      edited();
    }} />
  </>;

  return <>
    {offline && <OfflineState message={t.offline} />}
    <form noValidate onSubmit={(event) => { event.preventDefault(); void submit(); }}
      style={{ display: 'grid', gap: space[3] }}>
      <label style={{ display: 'grid', gap: space[2], ...text(type.label) }}>
        {t.category}
        <select className="jk-input" value={category} aria-invalid={invalid === 'category' || undefined}
          disabled={sending || offline} style={{ ...fieldSurface(invalid === 'category', sending || offline), ...text(type.body) }}
          onChange={(event) => { setCategory(event.target.value as SupportCategory | ''); edited(); }}>
          <option value="">{t.chooseCategory}</option>
          {SUPPORT_CATEGORIES.map((option) => <option key={option} value={option}>{t.categories[option]}</option>)}
        </select>
      </label>
      <TextArea label={t.message} value={message} error={invalid === 'message'} disabled={sending || offline}
        onChange={(event) => { setMessage(event.target.value); edited(); }} />
      {invalid && <ErrorState message={invalid === 'category' ? t.categoryError : messageError} />}
      {sending && <LoadingState label={t.sending} rows={1} />}
      {!offline && error && (error.code === 'network_error' ? <OfflineState message={t.offline} />
        : <RequestState error={{ code: error.code, status: 'status' in error ? error.status : undefined }}
          fallback={t.sendError} />)}
      <Button submit disabled={sending || offline} label={sending ? t.sending : error ? en.screenState.retry : t.submit} />
    </form>
  </>;
}

export function HelpScreen({ token }: { token: string | null | undefined }) {
  return <Screen>
    <Title>{t.title}</Title>
    <section aria-labelledby="help-questions" style={{ display: 'grid', gap: space[2] }}>
      <h2 id="help-questions" style={headingStyle}>{t.questions}</h2>
      {faq.map(({ question, answer }) => (
        <details key={question} style={{ backgroundColor: c('surface'), borderRadius: radius.md, paddingInline: space[3] }}>
          <summary className="jk-input" style={{ ...text(type.label), minHeight: size.touchMin, alignContent: 'center', cursor: 'pointer' }}>
            {question}
          </summary>
          <div style={{ paddingBottom: space[3] }}><Body>{answer}</Body></div>
        </details>
      ))}
    </section>
    <section aria-labelledby="contact-support" style={{ display: 'grid', gap: space[3] }}>
      <h2 id="contact-support" style={headingStyle}>{t.contact}</h2>
      {token === undefined ? <LoadingState label={en.signIn.loadingSession} rows={1} />
        : token === null ? <NotAllowedState message={t.signedOut} href="/phone" label={en.signIn.start} />
        : <SupportForm key={token} token={token} />}
    </section>
    <Link className="jk-btn" href="/" style={{ ...text(type.button), color: c('link'), minHeight: size.touchMin, alignContent: 'center' }}>
      {en.push.back}
    </Link>
  </Screen>;
}

export default function Help() {
  const { token } = useSession();
  return <HelpScreen token={token} />;
}
