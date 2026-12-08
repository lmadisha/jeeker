import { fontFamily, radius, size, space, themes, type } from '@jeeker/design-tokens';
import type { ReactNode } from 'react';
import { Pressable, StatusBar, Text, TextInput, View, useColorScheme, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export function useTheme() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { scheme, colours: themes[scheme] } as const;
}

export function Screen({ children }: { children: ReactNode }) {
  const { scheme, colours } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colours.canvas, padding: size.screenMargin }}>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
      <View style={{ flex: 1, gap: space[4] }}>{children}</View>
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

export function Body({ children, secondary = true }: { children: string; secondary?: boolean }) {
  const { colours } = useTheme();
  return (
    <Text style={{ ...type.bodyLg, fontFamily: fontFamily.text, color: secondary ? colours.textSecondary : colours.text }}>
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
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  quiet?: boolean;
}) {
  const { colours } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: size.controlLg,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: space[6],
        backgroundColor: quiet ? 'transparent' : disabled ? colours.surface : pressed ? colours.actionPressed : colours.action,
      })}
    >
      <Text
        style={{
          ...type.button,
          fontFamily: fontFamily.text,
          color: quiet ? (disabled ? colours.textTertiary : colours.link) : disabled ? colours.textSecondary : colours.onAction,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Field({ label, error, style, ...input }: TextInputProps & { label: string; error?: string }) {
  const { colours } = useTheme();
  return (
    <View style={{ gap: space[2] }}>
      <Text style={{ ...type.label, fontFamily: fontFamily.text, color: colours.text }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colours.textTertiary}
        style={[
          {
            ...type.bodyLg,
            minHeight: size.controlLg,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: error ? colours.error : colours.interactiveBoundary,
            paddingHorizontal: space[4],
            color: colours.text,
            backgroundColor: colours.canvas,
          },
          style,
        ]}
        {...input}
      />
    </View>
  );
}

/** The error line. `alert` makes screen readers announce it. */
export function ErrorText({ children }: { children?: string }) {
  const { colours } = useTheme();
  if (!children) return null;
  return (
    <Text accessibilityRole="alert" style={{ ...type.body, fontFamily: fontFamily.text, color: colours.error }}>
      {children}
    </Text>
  );
}
