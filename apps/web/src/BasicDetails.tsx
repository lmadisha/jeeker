'use client';

import { ApiError, newIdempotencyKey, updateDetails, type ClientOptions } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { MIN_AGE_YEARS, type MeResponse } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { apiBaseUrl } from './config';
import { useSession } from './session';
import { Body, Button, ErrorText, Field, Screen, Title } from './signin/ui';

type Problem = { message: string; field?: string };

function problemFor(error: unknown): Problem {
  if (!(error instanceof ApiError) || error.code === 'network_error') return { message: en.details.offline };
  if (error.status === 422) {
    const field = String(error.details?.field ?? '');
    return error.details?.reason === 'under_minimum_age'
      ? { message: en.details.underMinimumAge.replace('{years}', String(MIN_AGE_YEARS)), field }
      : { message: en.details.invalid, field };
  }
  return { message: en.details.failed };
}

/** S-05 on web. Calls PATCH /v1/me and hands the updated account to `onDone`. The photo is not built yet. */
export function BasicDetailsForm({ client, onDone }: { client: ClientOptions; onDone: (me: MeResponse) => void }) {
  const [values, setValues] = useState({ firstName: '', surname: '', dateOfBirth: '' });
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const key = useRef(newIdempotencyKey());

  const edit = (name: keyof typeof values) => (e: { target: { value: string } }) => {
    key.current = newIdempotencyKey(); // different details are a different request
    setValues((now) => ({ ...now, [name]: e.target.value }));
  };

  const submit = async () => {
    setSaving(true);
    setProblem(undefined);
    try {
      onDone(await updateDetails(client, values, key.current));
    } catch (error) {
      setProblem(problemFor(error));
      setSaving(false);
    }
  };

  const complete = values.firstName.trim() && values.surname.trim() && values.dateOfBirth;
  return (
    <Screen>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (complete && !saving) void submit();
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
      >
        <Title>{en.details.title}</Title>
        <Body>{en.details.hint}</Body>
        <Field label={en.details.firstName} autoComplete="given-name" value={values.firstName} onChange={edit('firstName')} error={problem?.field === 'first_name'} />
        <Field label={en.details.surname} autoComplete="family-name" value={values.surname} onChange={edit('surname')} error={problem?.field === 'surname'} />
        <Field
          label={en.details.dateOfBirth}
          type="date"
          autoComplete="bday"
          max={new Date().toISOString().slice(0, 10)}
          value={values.dateOfBirth}
          onChange={edit('dateOfBirth')}
          error={problem?.field === 'date_of_birth'}
        />
        <Button quiet disabled label={en.details.addPhoto} />
        <ErrorText>{problem?.message}</ErrorText>
        <Button
          submit
          disabled={!complete || saving}
          label={saving ? en.details.saving : problem ? en.details.retry : en.details.save}
        />
      </form>
    </Screen>
  );
}

export default function BasicDetails() {
  const router = useRouter();
  const { token } = useSession();
  return (
    <BasicDetailsForm
      client={{ baseUrl: apiBaseUrl, getToken: () => token ?? null }}
      onDone={() => router.replace('/')}
    />
  );
}
