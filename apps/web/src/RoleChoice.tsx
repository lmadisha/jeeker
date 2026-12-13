'use client';

import { LoadingState } from './components/ScreenState';
import { newIdempotencyKey, setRoles, ApiError, type ClientOptions } from '@jeeker/api-client';
import { dark, fontFamily, light, radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import type { AccountResponse, UserType } from '@jeeker/shared';
import { useRef, useState } from 'react';

const pair = (name: keyof typeof light) => `light-dark(${light[name]}, ${dark[name]})`;

const options: { type: UserType; label: string; hint: string }[] = [
  { type: 'client', label: en.roleClient, hint: en.roleClientHint },
  { type: 'worker', label: en.roleWorker, hint: en.roleWorkerHint },
];

/** S-04 on web. Calls POST /v1/me/roles and hands the updated account to `onDone`. */
export default function RoleChoice({ client, onDone }: { client: ClientOptions; onDone: (me: AccountResponse) => void }) {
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
    <main style={{ maxWidth: size.formMax, margin: '0 auto', padding: size.screenMargin, color: pair('text') }}>
      <h1 style={{ ...type.title1, fontFamily: fontFamily.displayWeb, lineHeight: `${type.title1.lineHeight}px` }}>
        {en.roleChoiceTitle}
      </h1>
      <p style={{ ...type.bodyLg, lineHeight: `${type.bodyLg.lineHeight}px`, color: pair('textSecondary') }}>
        {en.roleChoiceHint}
      </p>
      <div role="group" aria-label={en.roleChoiceTitle} style={{ display: 'grid', gap: space[3] }}>
        {options.map(({ type: t, label, hint }) => {
          const on = chosen.includes(t);
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(t)}
              style={{
                textAlign: 'left',
                minHeight: size.touchMin,
                padding: space[4],
                borderRadius: radius.lg,
                border: `2px solid ${on ? pair('action') : pair('interactiveBoundary')}`,
                backgroundColor: on ? pair('selected') : pair('canvas'),
                color: on ? pair('onSelected') : pair('text'),
                font: 'inherit',
              }}
            >
              <strong style={{ ...type.title3, fontFamily: fontFamily.displayWeb, display: 'block' }}>{label}</strong>
              <span style={type.body}>{hint}</span>
            </button>
          );
        })}
      </div>
      <p role="alert" style={{ ...type.body, color: pair('error'), minHeight: type.body.lineHeight }}>
        {message}
      </p>
      {status === 'saving' && <LoadingState label={en.roleSaving} rows={1} />}
      <button
        type="button"
        disabled={disabled}
        onClick={save}
        style={{
          ...type.button,
          width: '100%',
          minHeight: size.controlLg,
          borderRadius: radius.full,
          border: 'unset',
          backgroundColor: disabled ? pair('surface') : pair('action'),
          color: disabled ? pair('textTertiary') : pair('onAction'),
        }}
      >
        {status === 'saving' ? en.roleSaving : message ? en.roleRetry : en.roleContinue}
      </button>
    </main>
  );
}
