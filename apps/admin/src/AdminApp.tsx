import { LoadingState, EmptyState, ErrorState, RequestState, NotAllowedState } from './ScreenState';
import { codeLimitText, en, errorText, resendWaitText } from '@jeeker/i18n';
import { useEffect, useMemo, useState, type FormEvent } from 'react';

// Use the workspace entry points without adding dependencies to the frozen lockfile.
import { ApiError, createSession, getAdminOverview, getMe, keyPerRequest, requestPin } from '../../../packages/api-client/src';
import {
  ADMIN_MATRIX, DEFAULT_PHONE_COUNTRY, detectCountry, normaliseEmail, PIN_LENGTH, PIN_RESEND_WAIT_SECONDS, toE164,
  type AdminOverviewResponse, type MeResponse,
} from '../../../packages/shared/src';
import { Audit } from './Audit';
import { Disputes } from './Disputes';
import { FailedPayments } from './FailedPayments';
import { Categories } from './Categories';
import { Jobs } from './Jobs';
import { Reconciliation } from './Reconciliation';
import { Users } from './Users';
import { Reports } from './Reports';
import { SupportRequests } from './SupportRequests';
import { Verifications } from './Verifications';

const t = en.admin;
const storageKey = 'jeeker-admin-session';
const publicClient = { baseUrl: '' };
const authenticated = (token: string) => ({ ...publicClient, getToken: () => token });

type Admin = MeResponse & { admin_level: NonNullable<MeResponse['admin_level']> };
type Session = { token: string; admin: Admin };

function isAdmin(me: MeResponse): me is Admin {
  return me.admin_level !== null && !me.suspended;
}

function statusOf(error: unknown) {
  return error instanceof ApiError ? error.status : undefined;
}

export function AdminApp() {
  const [pendingToken, setPendingToken] = useState(() => sessionStorage.getItem(storageKey));
  const [session, setSession] = useState<Session>();
  const [refusal, setRefusal] = useState<string>();

  function clearSession(message?: string) {
    sessionStorage.removeItem(storageKey);
    setSession(undefined);
    setPendingToken(null);
    setRefusal(message);
  }

  function admit(token: string, admin: Admin) {
    sessionStorage.setItem(storageKey, token);
    setSession({ token, admin });
    setPendingToken(null);
  }

  return (
    <main className="console">
      <header className="console-header">
        <strong>{t.title}</strong>
        {session && <button type="button" onClick={() => clearSession()}>{t.signOut}</button>}
      </header>
      {session ? (
        <Overview session={session} onExit={clearSession} />
      ) : pendingToken ? (
        <CheckSession token={pendingToken} onAdmit={admit} onExit={clearSession} />
      ) : (
        <SignIn refusal={refusal} onToken={setPendingToken} />
      )}
    </main>
  );
}

function SignIn({ refusal, onToken }: { refusal?: string; onToken: (token: string) => void }) {
  const [number, setNumber] = useState('');
  const [emailMode, setEmailMode] = useState(false);
  const [phone, setPhone] = useState<string>();
  const [pin, setPin] = useState('');
  const [keyFor] = useState(keyPerRequest);
  const [error, setError] = useState(refusal);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (!wait) return;
    // By the clock: a browser slows the timers of a hidden tab, and a wait can last ten minutes.
    const end = Date.now() + wait * 1000;
    const timer = window.setTimeout(() => setWait(Math.max(0, Math.min(wait - 1, Math.ceil((end - Date.now()) / 1000)))), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  function showError(failure: unknown) {
    const code = failure instanceof ApiError ? failure.code : 'unknown';
    setError(code === 'network_error' ? t.offline
      : emailMode && code === 'invalid_pin' ? en.signIn.emailCodeInvalid
      : errorText(code));
  }

  async function sendPin(target: string) {
    setError(undefined);
    setBusy(true);
    try {
      await requestPin(publicClient, emailMode ? { email: target } : target);
      setPhone(target);
      setWait(PIN_RESEND_WAIT_SECONDS);
    } catch (failure) {
      const details = failure instanceof ApiError && failure.code === 'rate_limited' ? failure.details : undefined;
      const seconds = details?.retry_after_seconds;
      const limit = codeLimitText(failure, emailMode);
      if (limit) {
        if (phone && details?.reason === 'new_pin_required' && typeof seconds === 'number') setWait(seconds);
        return setError(limit);
      }
      if (typeof seconds === 'number' && seconds > 0) {
        setPhone(target);
        setWait(seconds);
      } else showError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!phone) {
      const detected = detectCountry(number.trim());
      const target = emailMode ? normaliseEmail(number)
        : toE164(detected?.country ?? DEFAULT_PHONE_COUNTRY, detected?.nationalNumber ?? number.trim());
      if (!target) return setError(errorText('validation_failed'));
      return sendPin(target);
    }
    if (pin.length !== PIN_LENGTH) return setError(errorText('validation_failed'));
    setError(undefined);
    setBusy(true);
    try {
      const identity = emailMode ? { email: phone } : phone;
      const { token } = await createSession(publicClient, identity, pin, keyFor(identity, pin));
      onToken(token);
    } catch (failure) {
      const details = failure instanceof ApiError ? failure.details : undefined;
      if (details?.reason === 'new_pin_required' && typeof details.retry_after_seconds === 'number') {
        setWait(details.retry_after_seconds);
      }
      const limit = codeLimitText(failure, emailMode);
      if (limit) setError(limit);
      else showError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="console-panel console-signin" aria-labelledby="signin-title">
      <h1 id="signin-title">{phone ? (emailMode ? en.signIn.emailCodeTitle : t.pinTitle) : t.signInTitle}</h1>
      <p>{phone ? (emailMode ? en.signIn.emailPinBody : t.pinBody.replace('{phone}', phone))
        : emailMode ? en.signIn.emailBody : t.phoneBody}</p>
      {!phone && <div className="console-actions">
        <button type="button" aria-pressed={!emailMode} disabled={busy}
          onClick={() => { setEmailMode(false); setNumber(''); setError(undefined); }}>{en.signIn.continuePhone}</button>
        <button type="button" aria-pressed={emailMode} disabled={busy}
          onClick={() => { setEmailMode(true); setNumber(''); setError(undefined); }}>{en.signIn.continueEmail}</button>
      </div>}
      <form onSubmit={submit}>
        {phone ? (
          <label key="pin">
            {emailMode ? en.signIn.emailCodeLabel : t.pinLabel}
            <input autoComplete="one-time-code" inputMode="numeric" maxLength={PIN_LENGTH} value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))} />
          </label>
        ) : (
          <label key="phone">
            {emailMode ? en.email.address : t.phoneLabel}
            <input autoComplete={emailMode ? "email" : "tel"} type={emailMode ? "email" : "tel"} value={number} onChange={(event) => setNumber(event.target.value)} />
          </label>
        )}
        {busy && <LoadingState label={phone ? (emailMode ? en.email.verifying : t.verifying) : (emailMode ? en.email.sending : t.sending)} rows={1} />}
        {error === t.staffOnly ? <NotAllowedState message={error} /> : error && <ErrorState message={error} />}
        <button className="console-primary" disabled={busy} type="submit">
          {phone ? (busy ? (emailMode ? en.email.verifying : t.verifying) : t.verify)
            : emailMode ? (busy ? en.email.sending : en.email.send) : (busy ? t.sending : t.sendPin)}
        </button>
        {phone && (
          <div className="console-actions">
            <button disabled={busy || wait > 0} type="button" onClick={() => void sendPin(phone)}>
              {wait > 0
                ? resendWaitText(wait, emailMode)
                : emailMode ? en.signIn.emailCodeResend : t.resend}
            </button>
            <button disabled={busy} type="button" onClick={() => {
              setPhone(undefined);
              setPin('');
              setError(undefined);
            }}>{emailMode ? en.email.change : t.changeNumber}</button>
          </div>
        )}
      </form>
    </section>
  );
}

type Exit = (message?: string) => void;

function CheckSession({ token, onAdmit, onExit }: {
  token: string;
  onAdmit: (token: string, admin: Admin) => void;
  onExit: Exit;
}) {
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState<{ status?: number; code?: string; message: string }>();

  useEffect(() => {
    let active = true;
    void getMe(authenticated(token)).then((me) => {
      if (!active) return;
      if (isAdmin(me)) onAdmit(token, me);
      else onExit(t.staffOnly);
    }).catch((failure: unknown) => {
      if (!active) return;
      const status = statusOf(failure);
      if (status === 401) onExit(t.expired);
      else if (status === 403) onExit(t.staffOnly);
      else setError(failure instanceof ApiError ? failure : { message: t.checkError });
    });
    return () => { active = false; };
  }, [token, retry, onAdmit, onExit]);

  return (
    <section className="console-panel console-signin" aria-labelledby="check-title">
      <h1 id="check-title">{t.signInTitle}</h1>
      <RequestState error={error} loading={t.checking} onExit={() => onExit()} exitLabel={t.signOut}
        retry={() => { setError(undefined); setRetry((count) => count + 1); }} />
      {error && <button type="button" onClick={() => onExit()}>{t.signOut}</button>}
    </section>
  );
}

function Overview({ session, onExit }: { session: Session; onExit: Exit }) {
  const [overview, setOverview] = useState<AdminOverviewResponse>();
  const [error, setError] = useState<{ status?: number; code?: string; message: string }>();
  const [retry, setRetry] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [reviewingJobs, setReviewingJobs] = useState(false);
  const [reviewingDisputes, setReviewingDisputes] = useState(false);
  const [reviewingReports, setReviewingReports] = useState(false);
  const [viewingSupport, setViewingSupport] = useState(false);
  const [auditing, setAuditing] = useState(false);
  const [checkingPayments, setCheckingPayments] = useState(false);
  const [resending, setResending] = useState(false);
  const [findingUsers, setFindingUsers] = useState(false);
  const [categorising, setCategorising] = useState(false);
  const options = useMemo(() => authenticated(session.token), [session.token]);

  useEffect(() => {
    let active = true;
    void getAdminOverview(authenticated(session.token)).then((result) => {
      if (active) setOverview(result);
    }).catch((failure: unknown) => {
      if (!active) return;
      const status = statusOf(failure);
      if (status === 401) onExit(t.expired);
      else if (status === 403) onExit(t.staffOnly);
      else setError(failure instanceof ApiError ? failure : { message: t.overviewError });
    });
    return () => { active = false; };
  }, [session, retry, onExit]);

  const { first_name: firstName, admin_level: adminLevel } = session.admin;
  const level = t.levels[adminLevel];
  const identity = firstName ? t.staffIdentity.replace('{level}', level).replace('{name}', () => firstName) : level;
  if (reviewing) return <Verifications options={options} onBack={() => { setOverview(undefined); setRetry(retry + 1); setReviewing(false); }} onExit={onExit} />;
  if (reviewingJobs) return <Jobs options={options} onBack={() => { setOverview(undefined); setRetry(retry + 1); setReviewingJobs(false); }} onExit={onExit} />;
  if (reviewingDisputes) return <Disputes options={options} onBack={() => { setOverview(undefined); setRetry(retry + 1); setReviewingDisputes(false); }} onExit={onExit} />;
  if (reviewingReports) return <Reports options={options} selfId={session.admin.id} adminLevel={adminLevel} onBack={() => { setOverview(undefined); setRetry(retry + 1); setReviewingReports(false); }} onExit={onExit} />;
  if (viewingSupport) return <SupportRequests options={options} selfId={session.admin.id} adminLevel={adminLevel} onBack={() => setViewingSupport(false)} onExit={onExit} />;
  if (auditing) return <Audit options={options} selfId={session.admin.id} onBack={() => setAuditing(false)} onExit={onExit} />;
  if (findingUsers) return <Users options={options} selfId={session.admin.id} adminLevel={adminLevel} onBack={() => setFindingUsers(false)} onExit={onExit} />;
  if (categorising) return <Categories options={options} onBack={() => setCategorising(false)} onExit={onExit} />;
  if (checkingPayments) return <Reconciliation options={options} onBack={() => { setOverview(undefined); setRetry(retry + 1); setCheckingPayments(false); }} onExit={onExit} />;
  if (resending) return <FailedPayments options={options} onBack={() => { setOverview(undefined); setRetry(retry + 1); setResending(false); }} onExit={onExit} />;
  const canResolveDisputes = adminLevel === 'finance' || adminLevel === 'super_admin';
  const canDecide = adminLevel === 'moderator' || adminLevel === 'super_admin';
  const canReadPayments = ADMIN_MATRIX['admin.ledger.view'][adminLevel] === 'yes';
  const { queues, paymentAlerts, failedPayments } = overview ?? {};
  return (
    <section className="console-overview" aria-labelledby="overview-title">
      <h1 id="overview-title">{t.overviewTitle}</h1>
      <p>{identity}</p>
      {queues ? (
        <>
          <dl className="console-queues">
            {(Object.keys(t.queues) as (keyof typeof t.queues)[]).map((key) => (
              <div className="console-panel console-queue" key={key}>
                <dt>{key === 'jobsInReview' && canDecide ? (
                  <button className="console-link" type="button" onClick={() => setReviewingJobs(true)}>{t.queues[key]}</button>
                ) : key === 'openDisputes' && canResolveDisputes ? (
                  <button className="console-link" type="button" onClick={() => setReviewingDisputes(true)}>{t.queues[key]}</button>
                ) : key === 'openReports' && canDecide ? (
                  <button className="console-link" type="button" onClick={() => setReviewingReports(true)}>{t.queues[key]}</button>
                ) : t.queues[key]}</dt>
                <dd>{queues[key]}</dd>
              </div>
            ))}
            {canReadPayments && (
              <div className="console-panel console-queue">
                <dt><button className="console-link" type="button" onClick={() => setCheckingPayments(true)}>{t.reconciliation.title}</button></dt>
                {paymentAlerts ? (
                  <>
                    <dd role={paymentAlerts.differenceCount > 0 ? 'alert' : undefined}>
                      {paymentAlerts.status === 'failed' ? t.reconciliation.failed : paymentAlerts.differenceCount}
                    </dd>
                    <dd className="console-queue-note">
                      <time dateTime={paymentAlerts.date}>{paymentAlerts.date}</time>
                    </dd>
                  </>
                ) : <dd className="console-queue-note">{t.reconciliation.noRun}</dd>}
              </div>
            )}
            {failedPayments !== undefined && (
              <div className="console-panel console-queue">
                <dt><button className="console-link" type="button" onClick={() => setResending(true)}>{t.failedPayments.title}</button></dt>
                <dd role={failedPayments > 0 ? 'alert' : undefined}>{failedPayments}</dd>
              </div>
            )}
          </dl>
          <div className="console-actions">
            {(adminLevel === 'moderator' || adminLevel === 'super_admin') && (
              <button className="console-primary" type="button" onClick={() => setReviewing(true)}>{t.reviewIds}</button>
            )}
            <button className="console-primary" type="button" onClick={() => setFindingUsers(true)}>{t.users.open}</button>
            {ADMIN_MATRIX['support.requests.manage'][adminLevel] === 'yes' && (
              <button className="console-primary" type="button" onClick={() => setViewingSupport(true)}>{en.help.staff.title}</button>
            )}
            {adminLevel === 'super_admin' && (
              <button className="console-primary" type="button" onClick={() => setAuditing(true)}>{t.audit.open}</button>
            )}
            {adminLevel === 'super_admin' && (
              <button className="console-primary" type="button" onClick={() => setCategorising(true)}>{t.categories.open}</button>
            )}
          </div>
          {Object.values(queues).every((count) => count === 0) && !failedPayments && <EmptyState message={t.empty} action={<button type="button" onClick={() => {
            setOverview(undefined); setRetry((count) => count + 1);
          }}>{en.screenState.checkAgain}</button>} />}
        </>
      ) : <RequestState error={error} loading={t.loading}
        retry={() => { setError(undefined); setRetry((count) => count + 1); }} />}
    </section>
  );
}
