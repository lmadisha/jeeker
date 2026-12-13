import { fontFamily, radius, size, space, themes, type } from '@jeeker/design-tokens';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Switch, Text, TextInput, View, useColorScheme, type SwitchProps, type TextInputProps, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export function useTheme() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { scheme, colours: themes[scheme] } as const;
}

export function Screen({ children, scroll }: { children: ReactNode; scroll?: boolean }) {
  const { colours } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colours.canvas, padding: size.screenMargin }}>
      {scroll
        ? <ScrollView contentContainerStyle={{ gap: space[4] }}>{children}</ScrollView>
        : <View style={{ flex: 1, gap: space[4] }}>{children}</View>}
    </SafeAreaView>
  );
}

export function Title({ children }: { children: string }) {
  const { colours } = useTheme();
  return (
    <Text accessibilityRole="header" style={{ ...type.title1, fontFamily: fontFamily.display, color: colours.text }}>
      {children}
    </Text>
  );
}

export function Body({ children, secondary = true, live }: { children: string; secondary?: boolean; live?: boolean }) {
  const { colours } = useTheme();
  return (
    <Text accessibilityLiveRegion={live ? 'polite' : undefined} style={{ ...type.bodyLg, fontFamily: fontFamily.text, color: secondary ? colours.textSecondary : colours.text }}>
      {children}
    </Text>
  );
}

/** Pill button. `quiet` is the text-only variant. */
export function Button({
  label,
  onPress,
  disabled,
  quiet,
  compact,
  accessibleLabel,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  quiet?: boolean;
  compact?: boolean;
  accessibleLabel?: string;
}) {
  const { colours } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibleLabel}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: compact ? size.touchMin : size.controlLg,
        width: compact ? size.touchMin : undefined,
        borderWidth: compact ? 1 : 0,
        borderColor: colours.interactiveBoundary,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: compact ? 0 : space[6],
        backgroundColor: compact ? disabled || pressed ? colours.surface : colours.clear : quiet ? colours.clear : disabled ? colours.surface : pressed ? colours.actionPressed : colours.action,
      })}
    >
      <Text
        style={{
          ...type.button,
          fontFamily: fontFamily.text,
          color: compact ? disabled ? colours.textSecondary : colours.text : quiet ? (disabled ? colours.textSecondary : colours.link) : disabled ? colours.textSecondary : colours.onAction,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function FieldFrame({ label, error, hint, children }: {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  const { colours } = useTheme();
  return (
    <View style={{ gap: space[2] }}>
      <Text style={{ ...type.label, fontFamily: fontFamily.text, color: colours.text }}>{label}</Text>
      {children}
      {hint && <Text style={{ ...type.body, color: colours.textSecondary }}>{hint}</Text>}
      <ErrorText>{error?.trim()}</ErrorText>
    </View>
  );
}

export function fieldSurface(colours: ReturnType<typeof useTheme>['colours'], focused: boolean, error?: string, disabled?: boolean): ViewStyle {
  return {
    minHeight: size.controlLg,
    borderRadius: radius.md,
    borderWidth: focused || error ? 2 : 1,
    borderColor: focused ? colours.focus : error ? colours.error : colours.interactiveBoundary,
    paddingHorizontal: space[4],
    backgroundColor: disabled ? colours.surface : colours.clear,
  };
}

export function Field({ label, error, hint, prefix, inlineError, style, ...input }: TextInputProps & {
  label: string;
  error?: string;
  hint?: string;
  prefix?: ReactNode;
  inlineError?: boolean;
}) {
  const { colours } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <FieldFrame label={label} error={inlineError ? error : undefined} hint={hint}>
      <View style={[
        fieldSurface(colours, focused, error, input.editable === false),
        { flexDirection: 'row', alignItems: 'center' },
      ]}>
        {prefix && (
          <View style={{ borderRightWidth: 1, borderRightColor: colours.borderStrong, paddingRight: space[3], marginRight: space[3] }}>
            {typeof prefix === 'string'
              ? <Text accessible={false} style={{ ...type.bodyLg, color: colours.text }}>{prefix}</Text>
              : prefix}
          </View>
        )}
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={[hint, inlineError && error?.trim()].filter(Boolean).join(' ') || undefined}
          placeholderTextColor={colours.textSecondary}
          {...input}
          onFocus={(event) => { setFocused(true); input.onFocus?.(event); }}
          onBlur={(event) => { setFocused(false); input.onBlur?.(event); }}
          style={[
            {
              ...(typeof prefix === 'string' ? type.display : type.bodyLg),
              flex: 1,
              alignSelf: 'stretch',
              paddingHorizontal: 0,
              color: colours.text,
            },
            style,
          ]}
        />
      </View>
    </FieldFrame>
  );
}

export function ThemedSwitch({ value, ...props }: SwitchProps) {
  const { colours } = useTheme();
  return (
    <Switch
      {...props}
      value={value}
      trackColor={{ true: colours.action, false: colours.interactiveBoundary }}
      ios_backgroundColor={colours.interactiveBoundary}
      thumbColor={value ? colours.onAction : colours.canvas}
    />
  );
}

/** The error line. `alert` makes screen readers announce it. */
export function ErrorText({ children }: { children?: string }) {
  const { colours } = useTheme();
  if (!children) return null;
  return (
    <Text accessibilityRole="alert" style={{ ...type.body, fontFamily: fontFamily.text, color: colours.error }}>
      <Text accessible={false}>⚠ </Text>{children}
    </Text>
  );
}
