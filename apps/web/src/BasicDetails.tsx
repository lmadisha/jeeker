'use client';

import { ApiError, getMe, newIdempotencyKey, updateDetails, uploadProfilePhoto, type ClientOptions } from '@jeeker/api-client';
import { radius, size, space } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { MIN_AGE_YEARS, PROFILE_PHOTO_JPEG_QUALITY, PROFILE_PHOTO_MAX_BYTES, PROFILE_PHOTO_MAX_SIDE, type AccountResponse, type MeResponse } from '@jeeker/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { DateField } from './components/DateField';
import { LoadingState, NotAllowedState } from './components/ScreenState';
import { apiBaseUrl } from './config';
import { useCompleteAccount, useMe } from './me';
import { useSession } from './session';
import { Body, Button, c, ErrorText, Field, Screen, Title } from './signin/ui';

type Problem = { message: string; field?: string; underAge?: boolean };

function problemFor(error: unknown): Problem {
  if (!(error instanceof ApiError) || error.code === 'network_error') return { message: en.details.offline };
  if (error.status === 422) {
    const field = String(error.details?.field ?? '');
    if (error.details?.reason === 'locked') return { message: en.details.dateOfBirthLocked, field };
    return error.details?.reason === 'under_minimum_age'
      ? { message: en.details.underMinimumAge.replace('{years}', String(MIN_AGE_YEARS)), field, underAge: true }
      : { message: en.details.invalid, field };
  }
  return { message: errorText(error.code) };
}

const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];

export async function compressPhoto(image: ImageBitmap, maxSide = PROFILE_PHOTO_MAX_SIDE) {
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Canvas unavailable.');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const photo = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', PROFILE_PHOTO_JPEG_QUALITY));
  if (!photo) throw new Error('JPEG encoding failed.');
  return photo;
}

/** S-05 on web. Saves the details and optional profile photo independently. */
export function BasicDetailsForm({ client, onDone, me, onBack, backLabel = en.settings.back }: {
  client: ClientOptions;
  onDone: (me: AccountResponse) => void;
  me?: MeResponse;
  onBack?: () => void;
  backLabel?: string;
}) {
  const [edits, setEdits] = useState<{ firstName?: string; surname?: string; dateOfBirth?: string }>({});
  const [loadedMe, setLoadedMe] = useState<MeResponse>();
  const account = loadedMe ?? me;
  const dateSaved = account?.details_complete;
  const savedSurname = account?.surname === undefined ? me?.surname : account.surname;
  const values = {
    firstName: edits.firstName ?? (dateSaved ? account?.first_name ?? '' : ''),
    surname: edits.surname ?? (dateSaved ? savedSurname ?? '' : ''),
    dateOfBirth: edits.dateOfBirth ?? '',
  };
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const request = useRef<{ body: string; key: string }>(undefined);
  const problemId = useId();
  const photoInput = useRef<HTMLInputElement>(null);
  const photoChanged = useRef(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string>();

  useEffect(() => {
    let active = true;
    void getMe(client).then((current) => {
      if (!active) return;
      setLoadedMe(current);
      if (!photoChanged.current) setPhoto(current.photo_url);
    }).catch(() => { /* The form stays usable if the account cannot be loaded. */ });
    return () => { active = false; };
  }, [client]);

  const pickPhoto = async (file: File) => {
    setUploading(true);
    setPhotoError(undefined);
    try {
      const image = !file.type || photoTypes.includes(file.type)
        ? await createImageBitmap(file).catch(() => null)
        : null;
      if (!image) return setPhotoError(en.details.photoWrongType);
      let compressed: Blob;
      try {
        compressed = await compressPhoto(image);
      } finally {
        image.close();
      }
      if (compressed.size > PROFILE_PHOTO_MAX_BYTES) return setPhotoError(en.details.photoTooLarge);
      const result = await uploadProfilePhoto(client, compressed, 'image/jpeg');
      photoChanged.current = true;
      setPhoto(result.photo_url);
    } catch (error) {
      const status = error instanceof ApiError ? error.status : undefined;
      setPhotoError(status === 413 ? en.details.photoTooLarge : status === 415 ? en.details.photoWrongType
        : status === 429 ? errorText('rate_limited') : en.details.photoFailed);
    } finally {
      setUploading(false);
    }
  };

  const edit = (name: keyof typeof values) => (value: string) => {
    setEdits((now) => ({ ...now, [name]: value }));
  };

  const submit = async () => {
    setSaving(true);
    setProblem(undefined);
    try {
      const details = {
        firstName: values.firstName, surname: values.surname,
        ...(!dateSaved && { dateOfBirth: values.dateOfBirth }),
      };
      const body = JSON.stringify(details);
      if (request.current?.body !== body) request.current = { body, key: newIdempotencyKey() };
      onDone(await updateDetails(client, details, request.current.key));
    } catch (error) {
      setProblem(problemFor(error));
      setSaving(false);
    }
  };

  const complete = values.firstName.trim() && values.surname.trim() && (dateSaved || values.dateOfBirth);
  return (
    <Screen>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (complete && !saving && !uploading) void submit();
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
      >
        <Title>{en.details.title}</Title>
        {!dateSaved && <Body>{en.details.hint}</Body>}
        <Field label={en.details.firstName} autoComplete="given-name" value={values.firstName} onChange={(event) => edit('firstName')(event.target.value)} error={problem?.field === 'first_name'} />
        <Field label={en.details.surname} autoComplete="family-name" value={values.surname} onChange={(event) => edit('surname')(event.target.value)} error={problem?.field === 'surname'} />
        {dateSaved ? <Body>{en.details.dateOfBirthSaved}</Body> : (
          <DateField
            yearFirst
            label={en.details.dateOfBirth}
            min="1900-01-01"
            max={new Date().toISOString().slice(0, 10)}
            value={values.dateOfBirth}
            onChange={edit('dateOfBirth')}
            error={problem?.field === 'date_of_birth'}
            describedBy={problem?.field === 'date_of_birth' ? problemId : undefined}
          />
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: space[3], flexWrap: 'wrap' }}>
          {photo ? (
            <img src={photo} alt={en.details.photoLabel} referrerPolicy="no-referrer" onError={() => setPhoto(null)}
              style={{ width: size.controlLg, height: size.controlLg, borderRadius: radius.full, backgroundColor: c('surface'), objectFit: 'cover' }} />
          ) : <Body>{en.details.photoPlaceholder}</Body>}
          <input
            ref={photoInput}
            type="file"
            accept={photoTypes.join(',')}
            hidden
            aria-label={en.details.photoLabel}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file && !uploading && !saving) void pickPhoto(file);
            }}
          />
          <Button action="write" quiet disabled={uploading || saving} label={photo ? en.details.changePhoto : en.details.addPhoto}
            onClick={() => photoInput.current?.click()} />
        </div>
        {uploading && <LoadingState label={en.details.photoUploading} rows={1} />}
        <ErrorText>{photoError}</ErrorText>
        {problem?.underAge
          ? <NotAllowedState id={problemId} message={problem.message} retry={() => setProblem(undefined)} retryLabel={en.screenState.editDetails} />
          : <ErrorText id={problemId}>{problem?.message}</ErrorText>}
        {saving && <LoadingState label={en.details.saving} rows={1} />}
        <Button action="write"
          submit
          disabled={!complete || saving || uploading}
          label={saving ? en.details.saving : problem ? en.details.retry : en.details.save}
        />
        {onBack && <Button quiet label={backLabel} onClick={onBack} disabled={saving} />}
      </form>
    </Screen>
  );
}

export default function BasicDetails() {
  const router = useRouter();
  const { token } = useSession();
  const client = useMemo(() => ({ baseUrl: apiBaseUrl, getToken: () => token ?? null }), [token]);
  const complete = useCompleteAccount();
  const { me, reload } = useMe();
  return (
    <BasicDetailsForm
      client={client}
      me={me}
      onDone={() => {
        if (complete) reload().catch(() => {});
        router.replace(complete ? '/profile' : '/');
      }}
      onBack={complete ? () => router.replace('/profile') : undefined}
      backLabel={en.push.back}
    />
  );
}
