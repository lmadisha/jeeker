import { ApiError, listMyApplications, newIdempotencyKey, withdrawApplication } from '@jeeker/api-client';
import { fontFamily, size, space, type } from '@jeeker/design-tokens';
import { en, myApplicationsErrorText } from '@jeeker/i18n';
import { APPLICATION_STATUSES, formatJobStart, myApplicationHref, type MyApplication } from '@jeeker/shared';
import { Link, useIsFocused, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LoadingState, EmptyState, RequestState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, ErrorText, Screen, Title, useTheme } from './signin/ui';

const t = en.myApplications;

function Applications({ token }: { token: string }) {
  const { colours } = useTheme();
  const [rows, setRows] = useState<MyApplication[]>();
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState<string | ApiError>();
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const [selected, setSelected] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const keys = useRef(new Map<string, string>());
  const inFlight = useRef(false);

  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    let active = true;
    listMyApplications({ baseUrl: apiBaseUrl, getToken: () => token }).then(
      (list) => {
        if (!active) return;
        setRows(list);
        setLoadError(undefined);
      },
      (error: unknown) => {
        if (active) setLoadError(error instanceof ApiError ? error : t.loadFailed);
      },
    );
    return () => { active = false; };
  }, [attempt, token, focused]);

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
      const message = error instanceof ApiError && code !== 'network_error' ? error.message : myApplicationsErrorText(code, t.withdrawFailed);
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
      {feedback?.error ? <ErrorText>{feedback.text}</ErrorText> : feedback && <Body live>{feedback.text}</Body>}
      {loadError && (
        <RequestState error={loadError} fallback={t.loadFailed} retry={reload}
          prerequisite={{ href: '/choose-role', label: en.screenState.chooseRole, message: en.screenState.workerRoleRequired }} />
      )}
      {!rows && !loadError && <LoadingState label={t.loading} />}
      {rows?.length === 0 && !loadError && <EmptyState message={t.empty} action={<Link href="/browse" asChild><Button quiet label={en.screenState.browseJobs} onPress={() => {}} /></Link>} />}
      {rows && APPLICATION_STATUSES.map((status) => {
        const group = rows.filter((row) => row.status === status);
        if (!group.length) return null;
        return (
          <View key={status}>
            <Text accessibilityRole="header" style={{ ...type.title2, fontFamily: fontFamily.display, color: colours.text }}>
              {t.groups[status]}
            </Text>
            {group.map((row) => {
              const { id, job, note } = row;
              const href = myApplicationHref(row, Date.now());
              return (
              <View key={id} style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colours.border, paddingVertical: space[3] }}>
                {href ? (
                  <Link href={href} asChild>
                    <Pressable accessibilityRole="link" style={{ minHeight: size.touchMin, justifyContent: 'center' }}>
                      <Text style={{ ...type.bodyLg, fontFamily: fontFamily.text, color: colours.link }}>{job.title}</Text>
                    </Pressable>
                  </Link>
                ) : <Text style={{ ...type.bodyLg, fontFamily: fontFamily.text, color: colours.text }}>{job.title}</Text>}
                <Body>{[formatJobStart(job.starts_at), job.area].filter(Boolean).join(' · ')}</Body>
                {note && <Body>{note}</Body>}
                {status === 'pending' && (selected === id ? (
                  <View style={{ gap: space[2], marginTop: space[3] }}>
                    <Body live>{t.confirm.replace('{job}', job.title)}</Body>
                    <ErrorText>{actionError}</ErrorText>
                    <Button action="write" label={busy ? t.withdrawing : t.confirmWithdraw} disabled={busy} onPress={() => void confirm(id)} />
                    <Button quiet label={t.keep} disabled={busy} onPress={() => setSelected(undefined)} />
                  </View>
                ) : (
                  <Button action="write" quiet label={t.withdraw} accessibleLabel={t.withdrawJob.replace('{job}', job.title)}
                    disabled={selected !== undefined} onPress={() => {
                      setFeedback(undefined);
                      setActionError(undefined);
                      setSelected(id);
                    }} />
                ))}
              </View>
              );
            })}
          </View>
        );
      })}
    </>
  );
}

export default function MyApplications() {
  const { token } = useSession();
  const router = useRouter();
  return (
    <Screen scroll>
      <Button quiet label={t.back} onPress={() => router.dismissTo('/')} />
      <Title>{t.title}</Title>
      {token === undefined ? <LoadingState label={en.signIn.loadingSession} /> :
        token ? <Applications key={token} token={token} /> : <Body>{en.errors.unauthenticated}</Body>}
    </Screen>
  );
}
