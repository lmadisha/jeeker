import { ApiError, createReport, newIdempotencyKey } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, reportErrorText } from '@jeeker/i18n';
import { parseReportTarget, REPORT_DETAILS_MAX_CHARS, REPORT_REASONS, type ReportReason, type ReportTarget } from '@jeeker/shared';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, ErrorText, Field, Screen, Title, useTheme } from './signin/ui';

const t = en.reports;

export function ReportLink(params: ReportTarget) {
  const { colours } = useTheme();
  return (
    <Link href={{ pathname: '/report', params: { ...params } }} asChild>
      <Pressable accessibilityRole="link" style={{ minHeight: size.touchMin, alignSelf: 'flex-start', justifyContent: 'center' }}>
        <Text style={{ ...type.button, color: colours.link }}>{t.link}</Text>
      </Pressable>
    </Link>
  );
}

function ReportForm({ targetType, targetId, token }: {
  targetType: unknown; targetId: unknown; token: string | null | undefined;
}) {
  const { colours } = useTheme();
  const [reason, setReason] = useState<ReportReason>();
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string>();
  const retryKey = useRef<string | undefined>(undefined);
  const inFlight = useRef(false);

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
      {token === undefined ? <Body live>{t.loading}</Body>
        : token === null ? <ErrorText>{t.signedOut}</ErrorText>
        : !target || error === 'not_found' ? <ErrorText>{t.missing}</ErrorText>
        : sent ? <Body live>{t.thanks}</Body>
        : (
          <>
            <View accessibilityRole="radiogroup" accessibilityLabel={t.reason}>
              <Text style={{ ...type.label, color: colours.text }}>{t.reason}</Text>
              {REPORT_REASONS.map((value) => (
                <Pressable key={value} accessibilityRole="radio" disabled={sending}
                  accessibilityState={{ checked: reason === value, disabled: sending }}
                  onPress={() => { setReason(value); edited(); }} style={{
                    flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: size.touchMin,
                    borderBottomWidth: 1, borderColor: colours.interactiveBoundary,
                  }}>
                  <View style={{
                    width: space[5], height: space[5], borderRadius: radius.full, borderWidth: 1,
                    borderColor: reason === value ? colours.action : colours.interactiveBoundary,
                    alignItems: 'center', justifyContent: 'center',
                  }}>
                    {reason === value && <View style={{
                      width: space[2], height: space[2], borderRadius: radius.full, backgroundColor: colours.action,
                    }} />}
                  </View>
                  <Text style={{ ...type.body, color: colours.text }}>{t.reasons[value]}</Text>
                </Pressable>
              ))}
            </View>
            <Field multiline label={reason === 'other' ? t.detailsRequired : t.detailsOptional}
              editable={!sending} value={details} style={{ minHeight: space[16], textAlignVertical: 'top' }}
              hint={t.detailsLimit.replace('{count}', String([...details].length)).replace('{max}', String(REPORT_DETAILS_MAX_CHARS))}
              onChangeText={(value) => {
                setDetails([...value].slice(0, REPORT_DETAILS_MAX_CHARS).join(''));
                edited();
              }} />
            {error && <ErrorText>{reportErrorText(error)}</ErrorText>}
            <Button disabled={sending || !valid} label={sending ? t.sending : error ? t.retry : t.send}
              onPress={() => void submit()} />
          </>
        )}
    </>
  );
}

export default function ReportOrBlock() {
  const { token } = useSession();
  const { targetType, targetId } = useLocalSearchParams();
  const router = useRouter();
  return (
    <Screen>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space[4], paddingBottom: space[6] }}>
        <Button quiet label={t.back} onPress={() => router.canGoBack() ? router.back() : router.replace('/')} />
        <ReportForm key={JSON.stringify([targetType, targetId, token])}
          token={token} targetType={targetType} targetId={targetId} />
      </ScrollView>
    </Screen>
  );
}
