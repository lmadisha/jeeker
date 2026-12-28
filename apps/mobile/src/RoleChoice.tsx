import { ApiError, newIdempotencyKey, setRoles, type ClientOptions } from '@jeeker/api-client';
import { radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import type { AccountResponse, UserType } from '@jeeker/shared';
import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { LoadingState } from './components/ScreenState';
import { Button, Screen, useTheme } from './signin/ui';

const options: { type: UserType; label: string; hint: string }[] = [
  { type: 'client', label: en.roleClient, hint: en.roleClientHint },
  { type: 'worker', label: en.roleWorker, hint: en.roleWorkerHint },
];

/** S-04 on mobile. Calls POST /v1/me/roles and hands the updated account to `onDone`. */
export default function RoleChoice({ client, onDone, initialTypes = [], onBack, backLabel = en.settings.back }: {
  client: ClientOptions;
  onDone: (me: AccountResponse) => void;
  initialTypes?: UserType[];
  onBack?: () => void;
  backLabel?: string;
}) {
  const { colours: c } = useTheme();
  const [chosen, setChosen] = useState<UserType[]>(initialTypes);
  const [status, setStatus] = useState<'idle' | 'saving' | 'offline' | 'limited' | 'failed'>('idle');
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
      setStatus(!(error instanceof ApiError) || error.code === 'network_error' ? 'offline'
        : error.code === 'rate_limited' ? 'limited' : 'failed');
    }
  };

  const message = status === 'offline' ? en.roleErrorOffline : status === 'failed' ? en.roleErrorFailed
    : status === 'limited' ? errorText('rate_limited') : null;
  const submitLabel = status === 'saving' ? en.roleSaving : message ? en.roleRetry : en.roleContinue;
  const disabled = chosen.length === 0 || status === 'saving';

  return (
    <Screen scroll>
      <Text accessibilityRole="header" style={{ ...type.title1, color: c.text }}>
        {en.roleChoiceTitle}
      </Text>
      <Text style={{ ...type.bodyLg, color: c.textSecondary, marginVertical: space[3] }}>{en.roleChoiceHint}</Text>
      <View style={{ gap: space[3] }}>
        {options.map(({ type: t, label, hint }) => {
          const on = chosen.includes(t);
          return (
            <Pressable
              key={t}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled: status === 'saving' }}
              disabled={status === 'saving'}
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
              <Text style={{ ...type.title3, color: on ? c.onSelected : c.text }}>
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
      <Button action="write" label={submitLabel} disabled={disabled} onPress={save} />
      {onBack && <Button quiet label={backLabel} onPress={onBack} disabled={status === 'saving'} />}
    </Screen>
  );
}
