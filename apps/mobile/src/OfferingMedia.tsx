import {
  ApiError,
  canSendAgain,
  deleteOfferingMedia,
  newIdempotencyKey,
  uploadOfferingMedia,
  type ClientOptions,
} from '@jeeker/api-client';
import { fontFamily, radius, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import {
  OFFERING_CLIP_MAX_BYTES,
  OFFERING_CLIP_MAX_SECONDS,
  OFFERING_MEDIA_MAX_ITEMS,
  OFFERING_PHOTO_JPEG_QUALITY,
  OFFERING_PHOTO_MAX_BYTES,
  OFFERING_PHOTO_MAX_SIDE,
  type OfferingMedia,
} from '@jeeker/shared';
import { File } from 'expo-file-system';
import {
  launchImageLibraryAsync,
  UIImagePickerControllerQualityType,
  VideoExportPreset,
} from 'expo-image-picker';
import { openBrowserAsync } from 'expo-web-browser';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Text, View } from 'react-native';

import { compressPhoto } from './compressPhoto';
import { Body, Button, ErrorText, useTheme } from './signin/ui';

const t = en.offeringMedia;

function Preview({ item, index }: { item: OfferingMedia; index: number }) {
  const [failed, setFailed] = useState(false);
  const { colours } = useTheme();
  const number = String(index + 1);
  if (item.kind === 'photo') {
    if (failed) return <Body>{t.loadFailed}</Body>;
    return (
      <Image source={{ uri: item.url }} accessible accessibilityRole="image" accessibilityLabel={t.photo.replace('{number}', number)}
        resizeMode="contain" onError={() => setFailed(true)}
        style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: radius.md, backgroundColor: colours.surface }} />
    );
  }
  return (
    <View style={{
      justifyContent: 'center', flexGrow: 1, aspectRatio: 4 / 3,
      borderRadius: radius.md, backgroundColor: colours.surface,
    }}>
      <Button quiet label={t.play.replace('{number}', number)}
        onPress={() => {
          setFailed(false);
          void openBrowserAsync(item.url).catch(() => setFailed(true));
        }} />
      {failed && <ErrorText>{t.playFailed}</ErrorText>}
    </View>
  );
}

export function OfferingMediaGrid({
  items, onRemove, busy,
}: {
  items: OfferingMedia[];
  onRemove?(id: string): void;
  busy?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
      {items.map((item, index) => (
        <View key={item.id} style={{ width: '47%' }}>
          <Preview key={item.url} item={item} index={index} />
          {onRemove && (
            <Button action="write" quiet label={t.remove} disabled={busy}
              accessibleLabel={t.removeLabel.replace('{item}', t[item.kind].replace('{number}', String(index + 1)))}
              onPress={() => onRemove(item.id)} />
          )}
        </View>
      ))}
    </View>
  );
}

type Upload = { file: ArrayBuffer; contentType: string; key: string };

function problemFor(error: unknown) {
  if (!(error instanceof ApiError)) return t.failed;
  if (error.code === 'network_error') return t.offline;
  if (error.code === 'rate_limited') return errorText(error.code);
  if (error.code === 'media_limit_reached') return t.limit;
  if (error.details?.field === 'clip_duration') {
    return t.tooLong.replace('{seconds}', String(OFFERING_CLIP_MAX_SECONDS));
  }
  if (error.status === 413) return t.tooLarge;
  if (error.status === 415) return t.wrongType;
  return t.failed;
}

export function OfferingMediaEditor({
  client, categoryId, initial,
}: {
  client: ClientOptions;
  categoryId: string;
  initial: OfferingMedia[];
}) {
  const { colours } = useTheme();
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState<'preparing' | 'uploading' | 'removing'>();
  const [problem, setProblem] = useState<string>();
  const [pending, setPending] = useState<Upload>();
  const removal = useRef<{ id: string; key: string }>(undefined);
  const full = items.length >= OFFERING_MEDIA_MAX_ITEMS;

  async function upload(next: Upload) {
    setBusy('uploading');
    setProblem(undefined);
    try {
      const item = await uploadOfferingMedia(client, categoryId, next.file, next.contentType, next.key);
      setItems((current) => [...current, item]);
      setPending(undefined);
    } catch (error) {
      setProblem(problemFor(error));
      setPending(error instanceof ApiError && canSendAgain(error) ? next : undefined);
    } finally {
      setBusy(undefined);
    }
  }

  async function pick(kind: OfferingMedia['kind']) {
    if (busy || full) return;
    setBusy('preparing');
    setProblem(undefined);
    try {
      const selected = await launchImageLibraryAsync(kind === 'photo' ? { mediaTypes: ['images'] } : {
        mediaTypes: ['videos'],
        videoMaxDuration: OFFERING_CLIP_MAX_SECONDS,
        videoQuality: UIImagePickerControllerQualityType.Medium,
        videoExportPreset: VideoExportPreset.MediumQuality,
      });
      const asset = selected.assets?.[0];
      if (!asset) return;
      setPending(undefined);
      if (kind === 'photo') {
        const file = await compressPhoto(asset.uri, OFFERING_PHOTO_MAX_SIDE, OFFERING_PHOTO_JPEG_QUALITY);
        if (!file) return setProblem(t.wrongType);
        try {
          if (file.size > OFFERING_PHOTO_MAX_BYTES) return setProblem(t.tooLarge);
          await upload({ file: await file.arrayBuffer(), contentType: 'image/jpeg', key: newIdempotencyKey() });
        } finally {
          try { file.delete(); } catch { /* Temporary file in the app cache. */ }
        }
      } else {
        const file = new File(asset.uri);
        const contentType = asset.mimeType ?? file.type;
        if (contentType !== 'video/mp4' && contentType !== 'video/quicktime') return setProblem(t.wrongType);
        if (file.size > OFFERING_CLIP_MAX_BYTES) return setProblem(t.tooLarge);
        if (!asset.duration || !Number.isFinite(asset.duration)) return setProblem(t.wrongType);
        if (asset.duration / 1000 > OFFERING_CLIP_MAX_SECONDS) {
          return setProblem(t.tooLong.replace('{seconds}', String(OFFERING_CLIP_MAX_SECONDS)));
        }
        await upload({ file: await file.arrayBuffer(), contentType, key: newIdempotencyKey() });
      }
    } catch (error) {
      setProblem(problemFor(error));
    } finally {
      setBusy(undefined);
    }
  }

  async function remove(id: string) {
    if (removal.current?.id !== id) removal.current = { id, key: newIdempotencyKey() };
    setBusy('removing');
    setProblem(undefined);
    try {
      await deleteOfferingMedia(client, categoryId, id, removal.current.key);
      setItems((current) => current.filter((item) => item.id !== id));
      removal.current = undefined;
    } catch (error) {
      setProblem(problemFor(error));
    } finally {
      setBusy(undefined);
    }
  }

  function confirmRemove(id: string) {
    Alert.alert(t.remove, t.confirm, [
      { text: t.cancel, style: 'cancel' },
      { text: t.remove, style: 'destructive', onPress: () => void remove(id) },
    ]);
  }

  return (
    <View style={{ gap: space[2] }}>
      <Text accessibilityRole="header" style={{ ...type.title3, fontFamily: fontFamily.display, color: colours.text }}>
        {t.title}
      </Text>
      <Body>{t.count.replace('{count}', String(items.length)).replace('{max}', String(OFFERING_MEDIA_MAX_ITEMS))}</Body>
      {items.length === 0 && <Body>{t.empty}</Body>}
      <OfferingMediaGrid items={items} busy={Boolean(busy)} onRemove={confirmRemove} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        <Button action="write" quiet label={t.addPhoto} disabled={full || Boolean(busy)} onPress={() => void pick('photo')} />
        <Button action="write" quiet label={t.addClip} disabled={full || Boolean(busy)} onPress={() => void pick('clip')} />
      </View>
      {busy && (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', gap: space[2] }}>
          <ActivityIndicator color={colours.action} />
          <Body>{t[busy]}</Body>
        </View>
      )}
      <ErrorText>{problem}</ErrorText>
      {pending && <Button action="write" quiet label={t.retry} disabled={full || Boolean(busy)} onPress={() => void upload(pending)} />}
    </View>
  );
}
