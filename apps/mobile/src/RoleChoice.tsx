import { LoadingState } from './components/ScreenState';
import { ApiError, newIdempotencyKey, setRoles, type ClientOptions } from '@jeeker/api-client';
import { fontFamily, radius, size, space, themes, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import type { AccountResponse, UserType } from '@jeeker/shared';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StatusBar, Text, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const options: { type: UserType; label: string; hint: string }[] = [
  { type: 'client', label: en.roleClient, hint: en.roleClientHint },
  { type: 'worker', label: en.roleWorker, hint: en.roleWorkerHint },
];

/** S-04 on mobile. Calls POST /v1/me/roles and hands the updated account to `onDone`. */
export default function RoleChoice({ client, onDone }: { client: ClientOptions; onDone: (me: AccountResponse) => void }) {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const c = themes[scheme];
  const [chosen, setChosen] = useState<UserType[]>([]);
  const [status, setStatus] = useState<'idle' | 'saving' | 'offline' | 'failed'>('idle');
  const key = useRef(newIdempotencyKey());

  const toggle = (t: UserType) => {
    key.current = newIdempotencyKey(); // a different choice is a different request
    setChosen((now) => (now.includes(t) ? now.filter((x) => x !== t) : [...now, t]));
  };

  const save = async () => {
    setStatus('saving');
    try {
      onDone(await setRoles(client, chosen, key.current));
    } catch (error) {
      // A rejected fetch (no ApiError) means the request never got an answer.
      setStatus(error instanceof ApiError && error.code !== 'network_error' ? 'failed' : 'offline');
    }
  };

  const message = status === 'offline' ? en.roleErrorOffline : status === 'failed' ? en.roleErrorFailed : null;
  const disabled = chosen.length === 0 || status === 'saving';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.canvas, padding: size.screenMargin }}>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
      <Text accessibilityRole="header" style={{ ...type.title1, fontFamily: fontFamily.text, color: c.text }}>
        {en.roleChoiceTitle}
      </Text>
      <Text style={{ ...type.bodyLg, color: c.textSecondary, marginVertical: space[3] }}>{en.roleChoiceHint}</Text>
      <View style={{ gap: space[3], flex: 1 }}>
        {options.map(({ type: t, label, hint }) => {
          const on = chosen.includes(t);
          return (
            <Pressable
              key={t}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() => toggle(t)}
              style={{
                minHeight: size.touchMin,
                padding: space[4],
                borderRadius: radius.lg,
                borderWidth: 2,
                borderColor: on ? c.action : c.interactiveBoundary,
                backgroundColor: on ? c.selected : c.canvas,
              }}
            >
              <Text style={{ ...type.title3, fontFamily: fontFamily.text, color: on ? c.onSelected : c.text }}>
                {label}
              </Text>
              <Text style={{ ...type.body, color: on ? c.onSelected : c.textSecondary }}>{hint}</Text>
            </Pressable>
          );
        })}
      </View>
      {message && (
        <Text accessibilityRole="alert" style={{ ...type.body, color: c.error, marginBottom: space[3] }}>
          {message}
        </Text>
      )}
      {status === 'saving' && <LoadingState label={en.roleSaving} rows={1} />}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={save}
        style={{
          minHeight: size.controlLg,
          borderRadius: radius.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: disabled ? c.surface : c.action,
        }}
      >
        {status === 'saving' ? (
          <ActivityIndicator color={c.textTertiary} accessibilityLabel={en.roleSaving} />
        ) : (
          <Text style={{ ...type.button, color: disabled ? c.textTertiary : c.onAction }}>
            {message ? en.roleRetry : en.roleContinue}
          </Text>
        )}
      </Pressable>
    </SafeAreaView>
  );
}
