import { blocksOfflineAction, type OfflineAction } from '@jeeker/api-client';
import { fontFamily, radius, size, space, themes, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, Switch, Text, TextInput, View, useColorScheme, type TextInputProps, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useOffline } from '../connectivity';

export function useTheme() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { scheme, colours: themes[scheme] } as const;
}

/**
 * The scrolling part of a page. `toEnd`: go to the end of the content and stay there while it grows.
 * On iOS the active field moves above the keyboard. One line does that by itself, a text area only after the first letter.
 */
export function PageScroll({ children, style, toEnd }: { children: ReactNode; style?: ViewStyle; toEnd?: boolean }) {
  const view = useRef<ComponentRef<typeof ScrollView>>(null);
  const room = useRef(0);
  const offset = useRef(0);
  const ios = Platform.OS === 'ios';
  useEffect(() => {
    if (toEnd) view.current?.scrollToEnd();
  }, [toEnd]);
  const showField = () => {
    const page = view.current?.getInnerViewRef();
    // A field can be active before the page has a size.
    if (!page || !room.current) return;
    TextInput.State.currentlyFocusedInput()?.measureLayout(page, (_x, y, _width, height) => {
      const end = y + height + space[4] - room.current;
      if (end > offset.current) view.current?.scrollTo({ y: Math.min(end, y) });
    });
  };
  return (
    <ScrollView ref={view} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space[4], ...style }}
      // The keyboard takes room, or another field becomes active while it is open.
      onLayout={ios ? ({ nativeEvent }) => { room.current = nativeEvent.layout.height; showField(); } : undefined}
      onFocus={ios ? showField : undefined}
      onScroll={ios ? ({ nativeEvent }) => { offset.current = nativeEvent.contentOffset.y; } : undefined}
      onContentSizeChange={() => { if (toEnd) view.current?.scrollToEnd(); }}>
      {children}
    </ScrollView>
  );
}

/**
 * `tab`: the content runs up to the tab bar, and the bottom margin scrolls with it.
 * `action`: the page's one main button, or null while it has none. The content scrolls and the button stays in a bar
 * under it, above the keyboard. `toEnd`: see `PageScroll`.
 */
export function Screen({ children, scroll, tab, action, toEnd }: {
  children: ReactNode; scroll?: boolean; tab?: boolean; action?: ReactNode; toEnd?: boolean;
}) {
  const { colours } = useTheme();
  if (action !== undefined) return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colours.canvas }}>
      <PageScroll toEnd={toEnd} style={{ padding: size.screenMargin, paddingBottom: space[6] }}>
        {children}
      </PageScroll>
      {action !== null && (
        <View style={{ paddingTop: space[3], paddingHorizontal: size.screenMargin, paddingBottom: space[5], borderTopWidth: 1, borderColor: colours.border, backgroundColor: colours.canvas }}>
          {action}
        </View>
      )}
    </SafeAreaView>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colours.canvas, padding: size.screenMargin, ...(tab && { paddingBottom: 0 }) }}>
      {scroll
        ? <PageScroll style={{ paddingBottom: tab ? size.screenMargin : 0 }}>{children}</PageScroll>
        : <View style={{ flex: 1, gap: space[4] }}>{children}</View>}
    </SafeAreaView>
  );
}

export function Title({ children }: { children: string }) {
  const { colours } = useTheme();
  return (
    <Text accessibilityRole="header" style={{ ...type.title1, color: colours.text }}>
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
  action,
  destructive,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  quiet?: boolean;
  compact?: boolean;
  accessibleLabel?: string;
  action?: OfflineAction;
  destructive?: boolean;
}) {
  const blocked = blocksOfflineAction(useOffline(), action);
  const inactive = disabled || blocked;
  const { colours } = useTheme();
  const button = (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={blocked ? en.screenState.offlineWrite : undefined}
      accessibilityLabel={accessibleLabel ?? label}
      accessibilityState={{ disabled: !!inactive }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: compact ? size.touchMin : size.controlLg,
        minWidth: size.touchMin,
        borderWidth: compact ? 1 : 0,
        borderColor: colours.interactiveBoundary,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: compact ? space[2] : space[6],
        paddingVertical: space[2],
        backgroundColor: compact ? inactive || pressed ? colours.surface : colours.clear : quiet ? colours.clear : inactive ? colours.surface : destructive ? colours.errorFill : pressed ? colours.actionPressed : colours.action,
      })}
    >
      <Text
        style={{
          ...type.button,
          fontFamily: fontFamily.text,
          color: compact ? inactive ? colours.textSecondary : colours.text : quiet ? (inactive ? colours.textSecondary : colours.link) : inactive ? colours.textSecondary : colours.onAction,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
  return blocked ? <>
    {button}
    <Text style={{ ...type.caption, fontFamily: fontFamily.text, color: colours.textSecondary }}>{en.screenState.offlineWrite}</Text>
  </> : button;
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
          accessibilityState={{ disabled: input.editable === false }}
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
              paddingVertical: space[2],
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

export function ThemedSwitch({ accessibilityLabel, accessibilityHint, value, disabled, onValueChange }: {
  accessibilityLabel: string;
  accessibilityHint?: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (value: boolean) => void;
}) {
  const { colours } = useTheme();
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint}
      accessibilityState={{ checked: value, disabled }} disabled={disabled}
      onPress={() => onValueChange(!value)}
      style={{ minWidth: size.touchMin, minHeight: size.touchMin, alignSelf: 'flex-start', justifyContent: 'center' }}>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch value={value} disabled={disabled}
          trackColor={{ true: colours.action, false: colours.interactiveBoundary }}
          ios_backgroundColor={colours.interactiveBoundary}
          thumbColor={value ? colours.onAction : colours.canvas} />
      </View>
    </Pressable>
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
