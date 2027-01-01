'use client';

import { createSettingsEditor, type ClientOptions } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en, SUPPORTED_LANGUAGES, supportFaq } from '@jeeker/i18n';
import { CANCELLATION, isPermitted, isRequiredNotice, NOTIFICATION_KINDS } from '@jeeker/shared';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { EmailForm } from './EmailForm';
import { BasicDetailsForm } from './BasicDetails';
import PageLink from './components/PageLink';
import { Select } from './components/Select';
import { LoadingState, NotAllowedState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useMe } from './me';
import RemoveGoogle from './RemoveGoogle';
import GoogleButton, { useGoogleOffered } from './signin/GoogleButton';
import SignOutButton from './signin/SignOutButton';
import { useOffline } from './connectivity';
import RoleChoice from './RoleChoice';
import { useSession } from './session';
import { Body, Button, c, Screen, text, Title } from './signin/ui';

const t = en.settings;
const cancellation = supportFaq(CANCELLATION, 'cancellation');
const policyKinds = ['terms', 'privacy', 'cancellation'] as const;

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} style={{ display: 'grid', gap: space[3], padding: space[4], background: c('surface'), borderRadius: radius.md }}>
      <h2 style={{ ...text(type.title3), margin: 0 }}>{label}</h2>
      {children}
    </section>
  );
}

export function SettingsForm({ client, confirmDeletion }: { client: ClientOptions; confirmDeletion: () => void }) {
  const { reload } = useMe();
  const offline = useOffline();
  const editor = useMemo(() => createSettingsEditor(client), [client]);
  const state = useSyncExternalStore(editor.subscribe, editor.snapshot, editor.snapshot);
  const [view, setView] = useState<'details' | 'roles' | 'delete' | 'emailChange' | 'emailVerify' | 'google'>();
  const [removal, setRemoval] = useState<'removed' | 'unsure'>();
  const offered = useGoogleOffered();
  const [language, setLanguage] = useState<string>();
  const requiredNoticesId = useId();
  const offlineReasonId = useId();
  const deletionHeading = useRef<HTMLHeadingElement>(null);
  const deletionTrigger = useRef<HTMLDivElement>(null);
  /** What the page shows of Google: the button that removes it, or the message that it is gone. */
  const google = useRef<HTMLDivElement>(null);
  /** Where the focus goes when a question is answered: the button in it, or the element itself. */
  const returnFocus = useRef<typeof deletionTrigger>(undefined);

  useEffect(() => {
    const target = returnFocus.current?.current;
    if (view === 'delete') deletionHeading.current?.focus();
    // Not there while the account is read again: then the focus waits, but not longer than that.
    else if (target || state.me) {
      (target?.querySelector('button') ?? target)?.focus();
      returnFocus.current = undefined;
    }
  }, [view, state.me]);

  useEffect(() => { void editor.load(); }, [editor]);
  const me = state.me;
  const settings = me?.settings;
  const blocked = offline || state.saving || !!state.error;
  const closeForm = () => setView(undefined);
  const finishForm = () => {
    closeForm();
    void editor.load();
    // The menu depends on the roles and the details.
    reload().catch(() => {});
  };

  if (me && view === 'details') return <BasicDetailsForm client={client} me={me} onDone={finishForm} onBack={closeForm} />;
  if (me && view === 'roles') return <RoleChoice client={client} initialTypes={me.types} onDone={finishForm} onBack={closeForm} />;

  const allowed = me && !me.suspended && isPermitted(me, 'account.manage');
  if (allowed && (view === 'emailChange' || view === 'emailVerify')) return <EmailForm client={client} initial={me}
    mode={view === 'emailChange' ? 'change' : 'verify'} onDone={finishForm} onBack={finishForm} />;
  if (allowed && view === 'delete') return <Screen>
    <h1 ref={deletionHeading} tabIndex={-1} style={{ ...text(type.title1), fontFamily: fontFamily.displayWeb, margin: 0 }}>
      {t.deletion.confirmTitle}
    </h1>
    <Body>{t.deletion.irreversible}</Body>
    <Body>{t.deletion.retained}</Body>
    <Button action="write" destructive label={t.deletion.confirm} disabled={offline}
      onClick={() => { if (!offline) confirmDeletion(); }} />
    <Button quiet label={t.deletion.cancel} onClick={() => { returnFocus.current = deletionTrigger; closeForm(); }} />
  </Screen>;
  if (allowed && view === 'google') return <RemoveGoogle client={client} me={me}
    onDone={(result) => { returnFocus.current = google; setRemoval(result); finishForm(); }}
    onBack={() => { returnFocus.current = google; closeForm(); }} />;
  const urls = me?.policy_urls;
  const hasGoogle = me?.social_providers?.includes('google');
  // On the account again: the message must not come back while the account is read the next time.
  if (hasGoogle && removal) setRemoval(undefined);
  const googleRemoved = removal === 'removed' || (removal === 'unsure' && !!me?.social_providers);
  const showPolicies = policyKinds.some((kind) => urls?.[kind]) || cancellation.length > 0;
  return <Screen>
    <PageLink href="/profile" />
    <Title>{t.title}</Title>
    {state.error?.status === 401
      ? <NotAllowedState message={en.errors.unauthenticated} href="/phone" label={en.signIn.start} />
      : <RequestState error={state.error} loading={state.loading} label={t.loading} retry={editor.retry}
        fallback={me ? t.saveFailed : t.loadFailed} empty={allowed && !settings ? t.empty : undefined} />}
    {googleRemoved && <div ref={google} role="status" tabIndex={-1}><Body>{t.google.removed}</Body></div>}
    {me && !allowed && <NotAllowedState message={me.suspended ? en.accountSuspended.body : en.screenState.notAllowed} />}
    {allowed && settings && <>
      {state.saving && <LoadingState label={t.saving} rows={1} />}
      {state.saved && <div role="status">{t.saved}</div>}
      {offline && <div id={offlineReasonId} role="status"><Body>{en.screenState.offlineWrite}</Body></div>}
      <Section label={t.account}>
        {me.first_name && <Body>{me.first_name}</Body>}
        <Button quiet label={t.editDetails} disabled={blocked} onClick={() => setView('details')} />
      </Section>
      <Section label={en.email.title}>
        <Body>{me.email ?? en.email.missing}</Body>
        {me.email && <Body>{me.email_verified ? en.email.verified : en.email.unverified}</Body>}
        {me.pendingEmail && <Body>{en.email.awaitingConfirmation.replace('{email}', () => me.pendingEmail ?? '')}</Body>}
        <Button quiet label={en.email.change} disabled={blocked} onClick={() => setView('emailChange')} />
        {(!me.email_verified || me.pendingEmail) && <Button quiet label={en.email.verify} disabled={blocked} onClick={() => setView('emailVerify')} />}
      </Section>
      {me.social_providers && (hasGoogle || offered) && <Section label={t.google.title}>
        <Body>{hasGoogle ? t.google.on : t.google.off}</Body>
        {hasGoogle ? <div ref={google} style={{ display: 'grid' }}>
          <Button quiet label={t.google.remove} disabled={blocked} onClick={() => setView('google')} />
        </div> : <GoogleButton offered account={me.id} disabled={blocked} />}
      </Section>}
      {isPermitted(me, 'roles.switch') && <Section label={t.roles}>
        <Body>{me.types.map((role) => role === 'client' ? en.roleClient : en.roleWorker).join(', ') || t.noRoles}</Body>
        <Button quiet label={t.changeRoles} disabled={blocked} onClick={() => setView('roles')} />
      </Section>}
      <Section label={t.language}>
        <Select hideLabel label={t.language} describedBy={offline ? offlineReasonId : undefined}
          value={language ?? settings.language} disabled={blocked} onChange={setLanguage}
          options={SUPPORTED_LANGUAGES.map((code) => ({ value: code, label: t.languages[code] }))} />
        <Button quiet label={t.saveLanguage} disabled={blocked} onClick={() => editor.save({ language: language ?? settings.language })} />
      </Section>
      <Section label={en.notifications.title}>
        <Body>{t.notificationsHint}</Body>
        <div id={requiredNoticesId}><Body>{t.requiredNotices}</Body></div>
        {NOTIFICATION_KINDS.map((kind) => {
          const locked = isRequiredNotice(kind);
          const enabled = locked || settings.notifications[kind];
          const disabled = blocked || locked;
          return <label key={kind} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: space[3], minHeight: size.touchMin, cursor: disabled ? undefined : 'pointer' }}>
            <span>{en.notifications[kind].title}</span>
            <span style={{ display: 'flex', position: 'relative', flexShrink: 0 }}>
              <input className="jk-input" type="checkbox" role="switch" checked={enabled} disabled={disabled}
                aria-describedby={locked ? requiredNoticesId : offline ? offlineReasonId : undefined}
                style={{ appearance: 'none', margin: 0, width: size.controlSm, height: size.icon, borderRadius: radius.full,
                  background: c(enabled ? 'action' : 'textSecondary'), cursor: 'inherit' }}
                onChange={(event) => editor.save({ notifications: { [kind]: event.target.checked } })} />
              <span aria-hidden style={{ position: 'absolute', pointerEvents: 'none', top: space[1],
                insetInlineStart: enabled ? undefined : space[1], insetInlineEnd: enabled ? space[1] : undefined,
                width: space[4], height: space[4], borderRadius: radius.full,
                background: c(enabled ? 'onAction' : 'canvas') }} />
            </span>
          </label>;
        })}
      </Section>
      {showPolicies && <Section label={t.policies}>
        {policyKinds.map((kind) => urls?.[kind] ? (
          <a key={kind} href={urls[kind]} style={{ color: c('link'), minHeight: size.touchMin, display: 'grid', alignItems: 'center' }}>{t[kind]}</a>
        ) : kind === 'cancellation' && cancellation.length > 0 ? (
          <details key={kind}>
            <summary style={{ minHeight: size.touchMin, lineHeight: `${size.touchMin}px`, color: c('link'), cursor: 'pointer' }}>{t.cancellation}</summary>
            {cancellation.map(({ question, answer }) => <div key={question}>
              <h3 style={text(type.label)}>{question}</h3><Body>{answer}</Body>
            </div>)}
          </details>
        ) : null)}
      </Section>}
    </>}
    <SignOutButton />
    {allowed && settings && <div ref={deletionTrigger} style={{ display: 'grid' }}>
      <Button quiet label={t.deletion.title} disabled={blocked} onClick={() => setView('delete')} />
    </div>}
  </Screen>;
}

export default function Settings() {
  const { token, confirmDeletion } = useSession();
  const client = useMemo(() => ({ baseUrl: apiBaseUrl, getToken: () => token ?? null }), [token]);
  if (token === undefined) return <Screen><LoadingState label={t.loading} /></Screen>;
  if (!token) return <Screen><Title>{t.title}</Title><NotAllowedState message={en.errors.unauthenticated} href="/phone" label={en.signIn.start} /></Screen>;
  return <SettingsForm key={token} client={client} confirmDeletion={confirmDeletion} />;
}
