'use client';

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
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

import { LoadingState, RequestState } from './components/ScreenState';
import { Select } from './components/Select';
import { apiBaseUrl } from './config';
import { NotVerified } from './NotVerified';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Field, Screen, Title } from './signin/ui';

const t = en.payoutAccount;
const empty = { accountHolder: '', bankCode: '', accountNumber: '', accountType: '' };
const typeOptions = [
  { value: 'cheque', label: t.cheque },
  { value: 'savings', label: t.savings },
];

/** W-14 on web. The bank details go to the provider through the API and are cleared once saved. */
export function PayoutAccountView({
  client,
  onBack,
}: {
  client: ClientOptions;
  onBack?: () => void;
}) {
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

  useEffect(() => {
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
  }, [client, check]);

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
    <Screen>
      <Title>{t.title}</Title>
      {!status && !loadError && (
        <LoadingState label={t.loading} />
      )}
      {loadError && <RequestState error={loadError} fallback={t.loadFailed} />}
      {loadError && <Button label={t.retry} onClick={() => setCheck((value) => value + 1)} />}
      {status?.exists && !replacing && (
        <section
          aria-label={t.saved}
          style={{
            backgroundColor: c('surface'),
            borderRadius: radius.lg,
            padding: space[4],
            display: 'grid',
            gap: space[2],
          }}
        >
          <div role="status">
            <Body>{t.saved}</Body>
          </div>
          <Body>{t.savedHint}</Body>
          <Button label={t.replace} onClick={() => setReplacing(true)} />
        </section>
      )}
      {status && !status.exists && <Body>{t.empty}</Body>}
      {showForm && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!saving) void submit();
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: space[4] }}
        >
          <Body>{t.hint}</Body>
          <Field
            label={t.accountHolder}
            autoComplete="off"
            value={values.accountHolder}
            onChange={(e) => edit('accountHolder')(e.target.value)}
            error={fieldError('accountHolder')}
          />
          <Field
            label={t.bankCode}
            hint={t.bankCodeHint}
            inputMode="numeric"
            autoComplete="off"
            value={values.bankCode}
            onChange={(e) => edit('bankCode')(e.target.value)}
            error={fieldError('bankCode')}
          />
          <Field
            label={t.accountNumber}
            hint={t.accountNumberHint}
            inputMode="numeric"
            autoComplete="off"
            value={values.accountNumber}
            onChange={(e) => edit('accountNumber')(e.target.value)}
            error={fieldError('accountNumber')}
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
          <Button action="write" submit label={saving ? t.saving : t.save} disabled={saving} />
          {replacing && (
            <Button
              quiet
              label={t.cancel}
              disabled={saving}
              onClick={() => {
                setReplacing(false);
                setValues(empty);
                setProblem(undefined);
              }}
            />
          )}
        </form>
      )}
      {onBack && <Button quiet label={en.myJobs.home} onClick={onBack} />}
    </Screen>
  );
}

export default function PayoutAccount() {
  const { token } = useSession();
  const router = useRouter();
  const client = useMemo(() => ({ baseUrl: apiBaseUrl, getToken: () => token ?? null }), [token]);
  const onBack = () => router.push('/');

  if (token) return <PayoutAccountView key={token} client={client} onBack={onBack} />;
  return (
    <Screen>
      <Title>{t.title}</Title>
      <Body>{token === undefined ? en.signIn.loadingSession : en.errors.unauthenticated}</Body>
      <Button quiet label={en.myJobs.home} onClick={onBack} />
    </Screen>
  );
}
