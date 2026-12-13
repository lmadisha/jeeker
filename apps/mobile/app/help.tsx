import { ApiError, apiUnreachable, newIdempotencyKey, submitSupportRequest, subscribeToApiReachability } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en, supportFaq } from '@jeeker/i18n';
import {
  AUTO_RELEASE_HOURS, CANCELLATION, FEE_RATE_BPS, SUPPORT_CATEGORIES, SUPPORT_MESSAGE_MAX_LENGTH,
  type SupportCategory, validSupportMessage,
} from '@jeeker/shared';
import { useRouter } from 'expo-router';
import { useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ErrorState, LoadingState, NotAllowedState, OfflineState, RequestState } from '../src/components/ScreenState';
import { apiBaseUrl } from '../src/config';
import { useSession } from '../src/session';
import { Body, Button, Field, Screen, Title, useTheme } from '../src/signin/ui';

const t = en.help;
const faq = supportFaq({ ...CANCELLATION, feePercent: FEE_RATE_BPS / 100, autoReleaseHours: AUTO_RELEASE_HOURS });
const messageError = t.messageError.replace('{max}', String(SUPPORT_MESSAGE_MAX_LENGTH));

function Questions() {
  const { colours } = useTheme();
  const [expanded, setExpanded] = useState<string>();
  return <View style={{ gap: space[2] }}>
    <Text accessibilityRole="header" style={{ ...type.title2, fontFamily: fontFamily.display, color: colours.text }}>{t.questions}</Text>
    {faq.map(({ question, answer }) => (
      <View key={question} style={{ backgroundColor: colours.surface, borderRadius: radius.md, paddingHorizontal: space[3] }}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: expanded === question }}
          onPress={() => setExpanded(expanded === question ? undefined : question)}
          style={{ minHeight: size.touchMin, justifyContent: 'center', paddingVertical: space[2] }}>
          <Text style={{ ...type.label, color: colours.text }}>{question}</Text>
        </Pressable>
        {expanded === question && <View style={{ paddingBottom: space[3] }}><Body>{answer}</Body></View>}
      </View>
    ))}
  </View>;
}

function SupportForm({ token }: { token: string }) {
  const { colours } = useTheme();
  const offline = useSyncExternalStore(subscribeToApiReachability, apiUnreachable);
  const [category, setCategory] = useState<SupportCategory>();
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [invalid, setInvalid] = useState<'category' | 'message'>();
  const [error, setError] = useState<ApiError | { code: string }>();
  const key = useRef<string | undefined>(undefined);
  const pending = useRef(false);

  function edited() {
    key.current = undefined;
    setInvalid(undefined);
    setError(undefined);
  }

  async function submit() {
    if (pending.current) return;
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
    <Body live>{t.sent}</Body>
    <Button quiet label={t.another} onPress={() => {
      setSent(false);
      setCategory(undefined);
      setMessage('');
      edited();
    }} />
  </>;

  return <>
    {offline && <OfflineState message={t.offline} />}
    <View accessibilityRole="radiogroup" accessibilityLabel={t.category} style={{ gap: space[2] }}>
      <Body>{t.category}</Body>
      {SUPPORT_CATEGORIES.map((option) => (
        <Pressable key={option} accessibilityRole="radio" accessibilityState={{ checked: category === option, disabled: sending }}
          disabled={sending} onPress={() => { setCategory(option); edited(); }}
          style={{
            minHeight: size.touchMin, paddingHorizontal: space[3], justifyContent: 'center',
            backgroundColor: category === option ? colours.action : colours.surface,
            borderRadius: radius.md, borderWidth: 1,
            borderColor: category === option ? colours.action : colours.interactiveBoundary,
          }}>
          <Text style={{ ...type.label, color: category === option ? colours.onAction : colours.text }}>{t.categories[option]}</Text>
        </Pressable>
      ))}
    </View>
    <Field label={t.message} multiline value={message} editable={!sending} error={invalid === 'message' ? messageError : undefined}
      onChangeText={(value) => { setMessage(value); edited(); }} />
    {invalid === 'category' && <ErrorState message={t.categoryError} />}
    {sending && <LoadingState label={t.sending} rows={1} />}
    {error && !offline && <RequestState error={{ code: error.code, status: 'status' in error ? error.status : undefined }}
      fallback={t.sendError} />}
    <Button disabled={sending} label={sending ? t.sending : offline || error ? en.screenState.retry : t.submit}
      onPress={() => void submit()} />
  </>;
}

export default function Help() {
  const { token } = useSession();
  const router = useRouter();
  const { colours } = useTheme();
  return <Screen scroll>
    <Title>{t.title}</Title>
    <Questions />
    <Text accessibilityRole="header" style={{ ...type.title2, fontFamily: fontFamily.display, color: colours.text }}>{t.contact}</Text>
    {token === undefined ? <LoadingState label={en.signIn.loadingSession} rows={1} />
      : token === null ? <NotAllowedState message={t.signedOut} href="/phone" label={en.signIn.start} />
      : <SupportForm key={token} token={token} />}
    <Button quiet label={en.signIn.back} onPress={() => router.replace('/')} />
  </Screen>;
}
