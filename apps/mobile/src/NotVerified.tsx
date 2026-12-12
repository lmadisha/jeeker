import { fontFamily, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';

import { Body, Button, useTheme } from './signin/ui';

const t = en.notVerified;

/** The "Not allowed yet" state for an `id_not_verified` refusal. Links straight to S-06. */
export function NotVerified() {
  const router = useRouter();
  const { colours } = useTheme();
  return (
    <View accessibilityRole="alert" style={{ gap: space[3] }}>
      <Text accessibilityRole="header" style={{ ...type.title2, fontFamily: fontFamily.display, color: colours.text }}>{t.title}</Text>
      <Body>{t.body}</Body>
      <Button label={t.action} onPress={() => router.push('/verify-id')} />
    </View>
  );
}
