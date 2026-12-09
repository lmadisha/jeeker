import { ApiError, getMe, newIdempotencyKey, updateDetails, uploadProfilePhoto, type ClientOptions } from '@jeeker/api-client';
import { radius, size, space } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { MIN_AGE_YEARS, PROFILE_PHOTO_JPEG_QUALITY, PROFILE_PHOTO_MAX_BYTES, PROFILE_PHOTO_MAX_SIDE, type AccountResponse } from '@jeeker/shared';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { launchImageLibraryAsync, requestMediaLibraryPermissionsAsync, type ImagePickerAsset } from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { Image, ScrollView, View } from 'react-native';

import { Body, Button, ErrorText, Field, Screen, Title, useTheme } from './signin/ui';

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

async function compressPhoto(asset: ImagePickerAsset) {
  const context = ImageManipulator.manipulate(asset.uri);
  try {
    let image = await context.renderAsync().catch(() => null);
    if (!image) return null;
    try {
      const scale = PROFILE_PHOTO_MAX_SIDE / Math.max(image.width, image.height);
      if (scale < 1) {
        context.resize({
          width: Math.max(1, Math.round(image.width * scale)),
          height: Math.max(1, Math.round(image.height * scale)),
        });
        const resized = await context.renderAsync();
        image.release();
        image = resized;
      }
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: PROFILE_PHOTO_JPEG_QUALITY });
      return new File(saved.uri);
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}

/** S-05 on mobile. Saves the details and optional profile photo independently. */
export default function BasicDetails({ client, onDone }: { client: ClientOptions; onDone: (me: AccountResponse) => void }) {
  const [values, setValues] = useState({ firstName: '', surname: '', dateOfBirth: '' });
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const key = useRef(newIdempotencyKey());
  const photoChanged = useRef(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string>();
  const { colours } = useTheme();

  useEffect(() => {
    let active = true;
    void getMe(client).then((me) => {
      if (active && !photoChanged.current) setPhoto(me.photo_url);
    }).catch(() => { /* The form stays usable if the current photo cannot be loaded. */ });
    return () => { active = false; };
  }, [client]);

  const pickPhoto = async () => {
    setPicking(true);
    setPhotoError(undefined);
    try {
      const permission = await requestMediaLibraryPermissionsAsync();
      if (!permission.granted) return setPhotoError(en.details.photoPermission);
      const selection = await launchImageLibraryAsync({ mediaTypes: ['images'] });
      if (selection.canceled) return;
      setUploading(true);
      const asset = selection.assets[0];
      if (!asset) return;
      const file = await compressPhoto(asset);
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
      setPhotoError(status === 413 ? en.details.photoTooLarge : status === 415 ? en.details.photoWrongType : en.details.photoFailed);
    } finally {
      setUploading(false);
      setPicking(false);
    }
  };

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
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space[4], paddingBottom: space[4] }}>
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
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], flexWrap: 'wrap' }}>
          {photo ? (
            <Image source={{ uri: photo }} accessibilityLabel={en.details.photoLabel} onError={() => setPhoto(null)}
              style={{ width: size.controlLg, height: size.controlLg, borderRadius: radius.full, backgroundColor: colours.surface }} />
          ) : <Body>{en.details.photoPlaceholder}</Body>}
          <Button quiet disabled={picking || saving} label={photo ? en.details.changePhoto : en.details.addPhoto}
            onPress={() => void pickPhoto()} />
        </View>
        {uploading && <View accessibilityLiveRegion="polite"><Body>{en.details.photoUploading}</Body></View>}
        <ErrorText>{photoError}</ErrorText>
        <ErrorText>{problem?.message}</ErrorText>
        <Button
          disabled={!complete || saving || picking}
          onPress={() => void submit()}
          label={saving ? en.details.saving : problem ? en.details.retry : en.details.save}
        />
      </ScrollView>
    </Screen>
  );
}
