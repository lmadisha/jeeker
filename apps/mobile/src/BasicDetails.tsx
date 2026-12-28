import { ApiError, getMe, newIdempotencyKey, updateDetails, uploadProfilePhoto, type ClientOptions } from '@jeeker/api-client';
import { radius, size, space } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { MIN_AGE_YEARS, PROFILE_PHOTO_MAX_BYTES, type AccountResponse, type MeResponse } from '@jeeker/shared';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { Image, ScrollView, View } from 'react-native';

import { LoadingState, NotAllowedState } from './components/ScreenState';
import { compressPhoto } from './compressPhoto';
import { Body, Button, ErrorText, Field, Screen, Title, useTheme } from './signin/ui';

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

/** S-05 on mobile. Saves the details and optional profile photo independently. */
export default function BasicDetails({ client, onDone, me, onBack, backLabel = en.settings.back }: {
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
  const photoChanged = useRef(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string>();
  const { colours } = useTheme();

  useEffect(() => {
    let active = true;
    void getMe(client).then((current) => {
      if (!active) return;
      setLoadedMe(current);
      if (!photoChanged.current) setPhoto(current.photo_url);
    }).catch(() => { /* The form stays usable if the account cannot be loaded. */ });
    return () => { active = false; };
  }, [client]);

  const pickPhoto = async () => {
    setPicking(true);
    setPhotoError(undefined);
    try {
      // The system photo picker hands over only the chosen image, so no library permission is asked for.
      const selection = await launchImageLibraryAsync({ mediaTypes: ['images'] });
      if (selection.canceled) return;
      setUploading(true);
      const asset = selection.assets[0];
      if (!asset) return;
      const file = await compressPhoto(asset.uri);
      if (!file) return setPhotoError(en.details.photoWrongType);
      try {
        if (file.size > PROFILE_PHOTO_MAX_BYTES) return setPhotoError(en.details.photoTooLarge);
        const result = await uploadProfilePhoto(client, await file.arrayBuffer(), 'image/jpeg');
        photoChanged.current = true;
        setPhoto(result.photo_url);
      } finally {
        try { file.delete(); } catch { /* The temporary file is in the app cache. */ }
      }
    } catch (error) {
      const status = error instanceof ApiError ? error.status : undefined;
      setPhotoError(status === 413 ? en.details.photoTooLarge : status === 415 ? en.details.photoWrongType
        : status === 429 ? errorText('rate_limited') : en.details.photoFailed);
    } finally {
      setUploading(false);
      setPicking(false);
    }
  };

  const edit = (name: keyof typeof values) => (text: string) => {
    setEdits((now) => ({ ...now, [name]: text }));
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

  const complete = !!(values.firstName.trim() && values.surname.trim() && (dateSaved || values.dateOfBirth));
  return (
    <Screen>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space[4], paddingBottom: space[4] }}>
        <Title>{en.details.title}</Title>
        {!dateSaved && <Body>{en.details.hint}</Body>}
        <Field label={en.details.firstName} autoComplete="given-name" value={values.firstName} onChangeText={edit('firstName')} error={problem?.field === 'first_name' ? ' ' : undefined} />
        <Field label={en.details.surname} autoComplete="family-name" value={values.surname} onChangeText={edit('surname')} error={problem?.field === 'surname' ? ' ' : undefined} />
        {dateSaved ? <Body>{en.details.dateOfBirthSaved}</Body> : (
          <>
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
          </>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], flexWrap: 'wrap' }}>
          {photo ? (
            <Image source={{ uri: photo }} accessible accessibilityRole="image" accessibilityLabel={en.details.photoLabel} onError={() => setPhoto(null)}
              style={{ width: size.controlLg, height: size.controlLg, borderRadius: radius.full, backgroundColor: colours.surface }} />
          ) : <Body>{en.details.photoPlaceholder}</Body>}
          <Button action="write" quiet disabled={picking || saving} label={photo ? en.details.changePhoto : en.details.addPhoto}
            onPress={() => void pickPhoto()} />
        </View>
        {uploading && <LoadingState label={en.details.photoUploading} rows={1} />}
        <ErrorText>{photoError}</ErrorText>
        {problem?.underAge
          ? <NotAllowedState message={problem.message} retry={() => setProblem(undefined)} retryLabel={en.screenState.editDetails} />
          : <ErrorText>{problem?.message}</ErrorText>}
        {saving && <LoadingState label={en.details.saving} rows={1} />}
        <Button action="write"
          disabled={!complete || saving || picking}
          onPress={() => void submit()}
          label={saving ? en.details.saving : problem ? en.details.retry : en.details.save}
        />
        {onBack && <Button quiet label={backLabel} onPress={onBack} disabled={saving} />}
      </ScrollView>
    </Screen>
  );
}
