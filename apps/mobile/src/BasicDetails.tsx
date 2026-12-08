import { ApiError, newIdempotencyKey, updateDetails, type ClientOptions } from '@jeeker/api-client';
import { en } from '@jeeker/i18n';
import { MIN_AGE_YEARS, type MeResponse } from '@jeeker/shared';
import { useRef, useState } from 'react';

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

/** S-05 on mobile. Calls PATCH /v1/me and hands the updated account to `onDone`. The photo is not built yet. */
export default function BasicDetails({ client, onDone }: { client: ClientOptions; onDone: (me: MeResponse) => void }) {
  const [values, setValues] = useState({ firstName: '', surname: '', dateOfBirth: '' });
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const key = useRef(newIdempotencyKey());

  const edit = (name: keyof typeof values) => (text: string) => {
    key.current = newIdempotencyKey(); // different details are a different request
    setValues((now) => ({ ...now, [name]: text }));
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

  const complete = !!(values.firstName.trim() && values.surname.trim() && values.dateOfBirth);
  return (
    <Screen>
      <Title>{en.details.title}</Title>
      <Body>{en.details.hint}</Body>
      <Field label={en.details.firstName} autoComplete="given-name" value={values.firstName} onChangeText={edit('firstName')} error={problem?.field === 'first_name' ? ' ' : undefined} />
      <Field label={en.details.surname} autoComplete="family-name" value={values.surname} onChangeText={edit('surname')} error={problem?.field === 'surname' ? ' ' : undefined} />
      <Field
        label={en.details.dateOfBirth}
        placeholder="YYYY-MM-DD"
        keyboardType="numbers-and-punctuation"
        maxLength={10}
        value={values.dateOfBirth}
        onChangeText={edit('dateOfBirth')}
        error={problem?.field === 'date_of_birth' ? ' ' : undefined}
      />
      <Body>{en.details.dateOfBirthHint}</Body>
      <Button quiet disabled label={en.details.addPhoto} onPress={() => {}} />
      <ErrorText>{problem?.message}</ErrorText>
      <Button
        disabled={!complete || saving}
        onPress={() => void submit()}
        label={saving ? en.details.saving : problem ? en.details.retry : en.details.save}
      />
    </Screen>
  );
}
