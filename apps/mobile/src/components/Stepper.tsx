import { space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { Text, View } from 'react-native';

import { Button, ErrorText, useTheme } from '../signin/ui';

export function Stepper({ label, value, onChange, min, max, error }: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  error?: string;
}) {
  const { colours } = useTheme();
  return (
    <View style={{ gap: space[2] }}>
      <Text style={{ ...type.label, color: colours.text }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
        <Button compact label="−" accessibleLabel={en.formControls.decrease.replace('{label}', label)} disabled={value <= min} onPress={() => onChange(value - 1)} />
        <Text accessibilityLiveRegion="polite" style={{ ...type.title2, color: colours.text }}>{value}</Text>
        <Button compact label="+" accessibleLabel={en.formControls.increase.replace('{label}', label)} disabled={value >= max} onPress={() => onChange(value + 1)} />
      </View>
      <ErrorText>{error}</ErrorText>
    </View>
  );
}
