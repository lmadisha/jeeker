import {
  ApiError,
  getPayoutAccount,
  newIdempotencyKey,
  savePayoutAccount,
  type ClientOptions,
} from '@jeeker/api-client';
import { radius, space } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { parsePayoutAccountInput, type PayoutAccountStatus } from '@jeeker/shared';
import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { LoadingState, RequestState } from './components/ScreenState';
import { Select } from './components/Select';
import { apiBaseUrl } from './config';
import { NotVerified } from './NotVerified';
import { useSession } from './session';
import { Body, Button, ErrorText, Field, Screen, Title, useTheme } from './signin/ui';

const t = en.payoutAccount;
const empty = { accountHolder: '', bankCode: '', accountNumber: '', accountType: '' };
const typeOptions = [
  { value: 'cheque', label: t.cheque },
  { value: 'savings', label: t.savings },
];

/** W-14 on mobile. The bank details go to the provider through the API and are cleared once saved. */
function PayoutAccountView({ client, onBack }: { client: ClientOptions; onBack?: () => void }) {
  const { colours } = useTheme();
  const [status, setStatus] = useState<PayoutAccountStatus>();
  const [loadError, setLoadError] = useState<ApiError | string>();
  const [check, setCheck] = useState(0);
  const [replacing, setReplacing] = useState(false);
  const [values, setValues] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{
    message: string;
    field?: string;
    notVerified?: boolean;
  }>();
  const key = useRef(newIdempotencyKey());

  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    let current = true;
    setLoadError(undefined);
    getPayoutAccount(client).then(
      (result) => current && setStatus(result),
      (failure: unknown) => {
        if (!current) return;
        setLoadError(failure instanceof ApiError ? failure : t.loadFailed);
      },
    );
    return () => {
      current = false;
    };
  }, [client, check, focused]);

  const edit = (name: keyof typeof empty) => (value: string) => {
    key.current = newIdempotencyKey(); // different details are a different request
    setValues((now) => ({ ...now, [name]: value }));
  };

  async function submit() {
    // Spaces and dashes are how people copy these numbers. The API takes digits only.
    const details = {
      ...values,
      bankCode: values.bankCode.replace(/[\s-]/g, ''),
      accountNumber: values.accountNumber.replace(/[\s-]/g, ''),
    };
    const parsed = parsePayoutAccountInput(details);
    if ('field' in parsed) return setProblem({ message: t.fieldInvalid, field: parsed.field });
    setSaving(true);
    setProblem(undefined);
    try {
      await savePayoutAccount(client, parsed.input, key.current);
      // Keep nothing the worker typed.
      setValues(empty);
      key.current = newIdempotencyKey();
      setReplacing(false);
      setStatus({ exists: true, updatedAt: new Date().toISOString() });
      setCheck((value) => value + 1);
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : 'network_error';
      if (code === 'validation_failed') {
        const field = failure instanceof ApiError ? String(failure.details?.field ?? '') : '';
        setProblem({ message: t.fieldInvalid, field });
      } else if (code === 'id_not_verified') setProblem({ message: '', notVerified: true });
      else if (code === 'network_error' || code === 'provider_unavailable')
        setProblem({ message: errorText(code) });
      else setProblem({ message: t.failed });
    } finally {
      setSaving(false);
    }
  }

  const showForm = status && (!status.exists || replacing);
  const fieldError = (name: string) => (problem?.field === name ? t.fieldInvalid : undefined);
  return (
    <Screen scroll>
      <Title>{t.title}</Title>
      {!status && !loadError && <LoadingState label={t.loading} />}
      {loadError && <RequestState error={loadError} fallback={t.loadFailed} />}
      {loadError && <Button label={t.retry} onPress={() => setCheck((value) => value + 1)} />}
      {status?.exists && !replacing && (
        <View
          style={{
            backgroundColor: colours.surface,
            borderRadius: radius.lg,
            padding: space[4],
            gap: space[2],
          }}
        >
          <Body live>{t.saved}</Body>
          <Body>{t.savedHint}</Body>
          <Button label={t.replace} onPress={() => setReplacing(true)} />
        </View>
      )}
      {status && !status.exists && <Body>{t.empty}</Body>}
      {showForm && (
        <View style={{ gap: space[4] }}>
          <Body>{t.hint}</Body>
          <Field
            label={t.accountHolder}
            autoComplete="off"
            importantForAutofill="no"
            autoCorrect={false}
            value={values.accountHolder}
            onChangeText={edit('accountHolder')}
            error={fieldError('accountHolder')}
            inlineError
          />
          <Field
            label={t.bankCode}
            hint={t.bankCodeHint}
            keyboardType="number-pad"
            autoComplete="off"
            importantForAutofill="no"
            value={values.bankCode}
            onChangeText={edit('bankCode')}
            error={fieldError('bankCode')}
            inlineError
          />
          <Field
            label={t.accountNumber}
            hint={t.accountNumberHint}
            keyboardType="number-pad"
            autoComplete="off"
            importantForAutofill="no"
            value={values.accountNumber}
            onChangeText={edit('accountNumber')}
            error={fieldError('accountNumber')}
            inlineError
          />
          <Select
            label={t.accountType}
            value={values.accountType}
            options={typeOptions}
            onChange={edit('accountType')}
            error={fieldError('accountType')}
          />
          {problem?.notVerified ? (
            <NotVerified />
          ) : (
            <ErrorText>{problem?.field ? undefined : problem?.message}</ErrorText>
          )}
          <Button action="write"
            label={saving ? t.saving : t.save}
            disabled={saving}
            onPress={() => void submit()}
          />
          {replacing && (
            <Button
              quiet
              label={t.cancel}
              disabled={saving}
              onPress={() => {
                setReplacing(false);
                setValues(empty);
                setProblem(undefined);
              }}
            />
          )}
        </View>
      )}
      {onBack && <Button quiet label={en.myJobs.home} onPress={onBack} />}
    </Screen>
  );
}

export default function PayoutAccount() {
  const { token } = useSession();
  const router = useRouter();
  const client = useMemo(() => ({ baseUrl: apiBaseUrl, getToken: () => token ?? null }), [token]);
  const onBack = () => router.replace('/');

  if (token) return <PayoutAccountView key={token} client={client} onBack={onBack} />;
  return (
    <Screen>
      <Title>{t.title}</Title>
      <Body>{token === undefined ? en.signIn.loadingSession : en.errors.unauthenticated}</Body>
      <Button quiet label={en.myJobs.home} onPress={onBack} />
    </Screen>
  );
}
