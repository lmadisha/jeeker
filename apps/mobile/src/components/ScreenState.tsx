import { accountPrerequisite, requestState, type RequestError } from '@jeeker/api-client';
import { fontFamily, radius, size, space, type } from '@jeeker/design-tokens';
import { en, errorText } from '@jeeker/i18n';
import { useRouter, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { openPage } from '../openPage';
import { Body, Button, ErrorText, useTheme } from '../signin/ui';

const t = en.screenState;

export function LoadingState({ label, rows = 3 }: { label: string; rows?: number }) {
  const { colours } = useTheme();
  return (
    <View accessibilityState={{ busy: true }} style={{ gap: space[3] }}>
      <Body live>{label}</Body>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ gap: space[3] }}>
        {Array.from({ length: rows }, (_, row) => (
          <View key={row} style={{ minHeight: size.controlMd, borderRadius: radius.md, backgroundColor: colours.surface, padding: space[3] }}>
            <View style={{ width: '40%', height: space[3], borderRadius: radius.full, backgroundColor: colours.borderStrong }} />
          </View>
        ))}
      </View>
    </View>
  );
}

export function EmptyState({ message, action }: { message: string; action?: ReactNode }) {
  return <View><Body live>{message}</Body>{action}</View>;
}

export function OfflineState({ retry, message = t.offline }: { retry?: () => void; message?: string }) {
  const { colours } = useTheme();
  return (
    <View style={{ backgroundColor: colours.surface, padding: space[3], borderRadius: radius.md }}>
      <Body live>{message}</Body>
      {retry && <Button label={t.retry} quiet onPress={() => retry()} />}
    </View>
  );
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  const { colours } = useTheme();
  return <View style={{ backgroundColor: colours.errorSurface, borderRadius: radius.md, padding: space[3] }}>
    <ErrorText>{message}</ErrorText>{retry && <Button quiet label={t.retry} onPress={() => retry()} />}
  </View>;
}

export function NotAllowedState({ title = t.notAllowed, message, href, label, retry, action, retryLabel = t.checkAgain }: {
  title?: string; message: string; href?: Href; label?: string; retry?: () => void; retryLabel?: string; action?: ReactNode;
}) {
  const router = useRouter();
  const { colours } = useTheme();
  return (
    <View style={{ gap: space[3] }}>
      <Text accessibilityRole="header" style={{ ...type.title2, fontFamily: fontFamily.display, color: colours.text }}>{title}</Text>
      <Body live>{message}</Body>
      {href && label && <Button label={label} onPress={() => openPage(router, href)} />}
      {action}
      {!href && retry && <Button quiet label={retryLabel} onPress={() => retry()} />}
    </View>
  );
}

export function RequestState({ error: failure, loading, empty, retry, label, emptyAction, fallback, prerequisite }: {
  error?: RequestError | string;
  loading?: boolean;
  empty?: string;
  retry?: () => void;
  label?: string;
  emptyAction?: ReactNode;
  fallback?: string;
  prerequisite?: { href: Href; label: string; message?: string };
}) {
  const error = typeof failure === 'string' ? { code: failure } : failure;
  switch (requestState({ error, loading, empty: !!empty })) {
    case 'loading': return <LoadingState label={label ?? en.startupLoading} />;
    case 'empty': return <EmptyState message={empty!} action={emptyAction} />;
    case 'offline': return <OfflineState retry={retry} />;
    case 'error': return <ErrorState message={error?.code === 'email_unavailable' || error?.code === 'rate_limited' ? errorText(error.code)
      : error?.message || fallback || (error?.code ? errorText(error.code) : t.error)} retry={retry} />;
    case 'notAllowed': {
      const account = error && accountPrerequisite(error);
      const action = account === 'verifyId' ? { href: '/verify-id' as const, label: en.notVerified.action }
        : account === 'basicDetails' ? { href: '/basic-details' as const, label: t.basicDetails }
        : account === 'email' ? { href: '/email?from=action' as const, label: en.email.verify }
        : account === 'workerEmail' || error?.code === 'account_suspended' ? undefined : prerequisite;
      const message = account === 'verifyId' ? en.notVerified.body
        : account === 'basicDetails' ? t.basicDetailsRequired
          : account === 'email' ? en.errors.email_unverified
          : account === 'workerEmail' ? en.email.workerUnverified
          : (action && 'message' in action ? action.message : undefined) || error?.message || fallback || t.notAllowed;
      return <NotAllowedState message={message} title={account === 'verifyId' ? en.notVerified.title : undefined} {...action} retry={retry} />;
    }
    default: return null;
  }
}
