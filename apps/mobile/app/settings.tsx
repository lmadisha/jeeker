import { createSettingsEditor, type SocialProof } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, SUPPORTED_LANGUAGES, supportFaq } from '@jeeker/i18n';
import { CANCELLATION, isPermitted, isRequiredNotice, NOTIFICATION_KINDS } from '@jeeker/shared';
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Linking, Pressable, Switch, Text, View } from 'react-native';

import { Back } from '../src/components/Back';
import { EmailForm } from '../src/EmailForm';
import BasicDetails from '../src/BasicDetails';
import { LoadingState, NotAllowedState, RequestState } from '../src/components/ScreenState';
import { apiBaseUrl } from '../src/config';
import { useOffline } from '../src/connectivity';
import RemoveGoogle from '../src/RemoveGoogle';
import RoleChoice from '../src/RoleChoice';
import { useMe } from '../src/me';
import { useSession } from '../src/session';
import ConfirmGoogle from '../src/signin/ConfirmGoogle';
import GoogleButton, { useGoogleOffered } from '../src/signin/GoogleButton';
import SignOutButton from '../src/signin/SignOutButton';
import { Body, Button, Screen, Title, useTheme } from '../src/signin/ui';

const t = en.settings;
const cancellation = supportFaq(CANCELLATION, 'cancellation');
const policyKinds = ['terms', 'privacy', 'cancellation'] as const;

function Section({ label, children }: { label: string; children: ReactNode }) {
  const { colours } = useTheme();
  return <View style={{ gap: space[3], padding: space[4], backgroundColor: colours.surface, borderRadius: radius.md }}>
    <Text accessibilityRole="header" style={{ ...type.title3, color: colours.text }}>{label}</Text>
    {children}
  </View>;
}

function SettingsForm({ token, confirmDeletion }: { token: string; confirmDeletion: () => void }) {
  const { reload } = useMe();
  const offline = useOffline();
  const { colours } = useTheme();
  const client = useMemo(() => ({ baseUrl: apiBaseUrl, getToken: () => token }), [token]);
  const editor = useMemo(() => createSettingsEditor(client), [client]);
  const state = useSyncExternalStore(editor.subscribe, editor.snapshot, editor.snapshot);
  const [view, setView] = useState<'details' | 'roles' | 'delete' | 'emailChange' | 'emailVerify' | 'google' | 'googleAdd'>();
  /** Google's answer, while the person proves again who they are. */
  const [proof, setProof] = useState<SocialProof>();
  const offered = useGoogleOffered();
  const [removal, setRemoval] = useState<'removed' | 'unsure'>();
  const [language, setLanguage] = useState<string>();
  const [cancellationOpen, setCancellationOpen] = useState(false);
  const [linkFailed, setLinkFailed] = useState(false);

  useEffect(() => { void editor.load(); }, [editor]);
  const me = state.me;
  const settings = me?.settings;
  const blocked = offline || state.saving || !!state.error;
  const closeForm = () => setView(undefined);
  // The menu and the other pages take the new roles and details from the account provider.
  const finishForm = () => { closeForm(); void editor.load(); void reload().catch(() => {}); };

  if (me && view === 'details') return <BasicDetails client={client} me={me} onDone={finishForm} onBack={closeForm} />;
  if (me && view === 'roles') return <RoleChoice client={client} initialTypes={me.types} onDone={finishForm} onBack={closeForm} />;
  if (view === 'googleAdd') return <ConfirmGoogle client={client} proof={proof!} onDone={finishForm} />;

  const allowed = me && !me.suspended && isPermitted(me, 'account.manage');
  if (allowed && (view === 'emailChange' || view === 'emailVerify')) return <EmailForm client={client} initial={me}
    mode={view === 'emailChange' ? 'change' : 'verify'} onDone={finishForm} onBack={finishForm} />;
  if (allowed && view === 'delete') return <Screen scroll>
    <Title>{t.deletion.confirmTitle}</Title>
    <Body>{t.deletion.irreversible}</Body>
    <Body>{t.deletion.retained}</Body>
    <Button action="write" destructive label={t.deletion.confirm} disabled={offline}
      onPress={() => { if (!offline) confirmDeletion(); }} />
    <Button quiet label={t.deletion.cancel} onPress={closeForm} />
  </Screen>;
  if (allowed && view === 'google') return <RemoveGoogle client={client} me={me}
    onDone={(result) => { setRemoval(result); finishForm(); }} onBack={closeForm} />;
  const urls = me?.policy_urls;
  const hasGoogle = me?.social_providers?.includes('google');
  // On the account again: the message must not come back while the account is read the next time.
  if (hasGoogle && removal) setRemoval(undefined);
  const googleRemoved = removal === 'removed' || (removal === 'unsure' && !!me?.social_providers);
  const showPolicies = policyKinds.some((kind) => urls?.[kind]) || cancellation.length > 0;
  const row = { minHeight: size.touchMin, alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', gap: space[3] } as const;
  return <Screen scroll>
    <Title>{t.title}</Title>
    {state.error?.status === 401
      ? <NotAllowedState message={en.errors.unauthenticated} href="/phone" label={en.signIn.start} />
      : <RequestState error={state.error} loading={state.loading} label={t.loading} retry={editor.retry}
        fallback={me ? t.saveFailed : t.loadFailed} empty={allowed && !settings ? t.empty : undefined} />}
    {googleRemoved && <Body live>{t.google.removed}</Body>}
    {me && !allowed && <NotAllowedState message={me.suspended ? en.accountSuspended.body : en.screenState.notAllowed} />}
    {allowed && settings && <>
      {state.saving && <LoadingState label={t.saving} rows={1} />}
      {state.saved && <Body live>{t.saved}</Body>}
      {offline && <Body live>{en.screenState.offlineWrite}</Body>}
      <Section label={t.account}>
        {me.first_name && <Body>{me.first_name}</Body>}
        <Button quiet label={t.editDetails} disabled={blocked} onPress={() => setView('details')} />
      </Section>
      <Section label={en.email.title}>
        <Body>{me.email ?? en.email.missing}</Body>
        {me.email && <Body>{me.email_verified ? en.email.verified : en.email.unverified}</Body>}
        {me.pendingEmail && <Body>{en.email.awaitingConfirmation.replace('{email}', () => me.pendingEmail ?? '')}</Body>}
        <Button quiet label={en.email.change} disabled={blocked} onPress={() => setView('emailChange')} />
        {(!me.email_verified || me.pendingEmail) && <Button quiet label={en.email.verify} disabled={blocked} onPress={() => setView('emailVerify')} />}
      </Section>
      {me.social_providers && (hasGoogle || offered) && <Section label={t.google.title}>
        <Body>{hasGoogle ? t.google.on : t.google.off}</Body>
        {hasGoogle ? <Button quiet label={t.google.remove} disabled={blocked} onPress={() => setView('google')} />
          : <GoogleButton offered adding disabled={blocked} onProof={(next) => { setProof(next); setView('googleAdd'); }} />}
      </Section>}
      {isPermitted(me, 'roles.switch') && <Section label={t.roles}>
        <Body>{me.types.map((role) => role === 'client' ? en.roleClient : en.roleWorker).join(', ') || t.noRoles}</Body>
        <Button quiet label={t.changeRoles} disabled={blocked} onPress={() => setView('roles')} />
      </Section>}
      <Section label={t.language}>
        <View accessibilityRole="radiogroup" accessibilityLabel={t.language}>
          {SUPPORTED_LANGUAGES.map((code) => {
            const checked = (language ?? settings.language) === code;
            return <Pressable key={code} accessibilityRole="radio" accessibilityState={{ checked, disabled: blocked }}
              disabled={blocked} onPress={() => setLanguage(code)} style={{
                minHeight: size.touchMin, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.md,
                backgroundColor: checked ? colours.selected : colours.canvas,
              }}>
              <Text style={{ ...type.label, color: checked ? colours.onSelected : colours.text }}>{t.languages[code]}</Text>
            </Pressable>;
          })}
        </View>
        <Button quiet label={t.saveLanguage} disabled={blocked} onPress={() => editor.save({ language: language ?? settings.language })} />
      </Section>
      <Section label={en.notifications.title}>
        <Body>{t.notificationsHint}</Body>
        <Body>{t.requiredNotices}</Body>
        {NOTIFICATION_KINDS.map((kind) => {
          const locked = isRequiredNotice(kind);
          return <View key={kind} style={row}>
            <Text accessible={false} style={{ ...type.body, color: colours.text, flex: 1 }}>{en.notifications[kind].title}</Text>
            <Switch accessibilityLabel={en.notifications[kind].title}
              accessibilityHint={locked ? t.requiredNotices : offline ? en.screenState.offlineWrite : undefined}
              value={locked || settings.notifications[kind]} disabled={blocked || locked}
              style={{ minHeight: size.touchMin, minWidth: size.touchMin }}
              onValueChange={(enabled) => editor.save({ notifications: { [kind]: enabled } })} />
          </View>;
        })}
      </Section>
      {showPolicies && <Section label={t.policies}>
        {policyKinds.map((kind) => {
          const url = urls?.[kind];
          if (url) return <Pressable key={kind} accessibilityRole="link" style={row} onPress={() => {
            setLinkFailed(false);
            void Linking.openURL(url).catch(() => setLinkFailed(true));
          }}><Text style={{ ...type.label, color: colours.link }}>{t[kind]}</Text></Pressable>;
          if (kind !== 'cancellation' || !cancellation.length) return null;
          return <View key={kind} style={{ gap: space[3] }}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: cancellationOpen }}
              style={row} onPress={() => setCancellationOpen(!cancellationOpen)}>
              <Text style={{ ...type.label, color: colours.link }}>{t.cancellation}</Text>
            </Pressable>
            {cancellationOpen && cancellation.map(({ question, answer }) => <View key={question} style={{ gap: space[2] }}>
              <Text accessibilityRole="header" style={{ ...type.label, color: colours.text }}>{question}</Text>
              <Body>{answer}</Body>
            </View>)}
          </View>;
        })}
        {linkFailed && <RequestState error="unknown" fallback={t.linkFailed} />}
      </Section>}
    </>}
    <SignOutButton />
    {allowed && settings && <Button quiet label={t.deletion.title} disabled={blocked} onPress={() => setView('delete')} />}
    <Back />
  </Screen>;
}

export default function Settings() {
  const { token, confirmDeletion } = useSession();
  if (token === undefined) return <Screen><LoadingState label={t.loading} /></Screen>;
  if (!token) return <Screen><Title>{t.title}</Title><NotAllowedState message={en.errors.unauthenticated} href="/phone" label={en.signIn.start} /></Screen>;
  return <SettingsForm key={token} token={token} confirmDeletion={confirmDeletion} />;
}
