import { radius, shadow, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, FieldFrame, fieldSurface, useTheme } from '../signin/ui';

export interface PickerFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  inline?: boolean;
}

export function Picker({ label, display, placeholder, error, hint, inline, children }: {
  label: string;
  display?: string;
  placeholder: string;
  error?: string;
  hint?: string;
  inline?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const { colours, scheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const close = () => setOpen(false);
  const closeLabel = en.formControls.close.replace('{label}', label);

  const control = (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${display || placeholder}`}
        accessibilityHint={[hint, error].filter(Boolean).join(' ') || undefined}
        accessibilityState={{ expanded: open }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={{ ...fieldSurface(colours, focused, error), ...(inline ? { borderWidth: focused ? 2 : 0, paddingHorizontal: 0, minHeight: size.touchMin, minWidth: size.touchMin, gap: space[2] } : {}), flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
      >
        <Text style={{ ...type.bodyLg, flexShrink: 1, color: display ? colours.text : colours.textSecondary }}>{display || placeholder}</Text>
        <Text accessible={false} style={{ ...type.bodyLg, color: colours.text }}>⌄</Text>
      </Pressable>
      {open && (
        <Modal transparent animationType="slide" visible onRequestClose={close}>
          <KeyboardAvoidingView behavior={inline && Platform.OS === 'ios' ? 'padding' : undefined}
            style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: colours.scrim }}>
            <Pressable accessible={false} importantForAccessibility="no" onPress={close} style={{ flex: 1 }} />
            <SafeAreaView edges={['bottom']} accessibilityViewIsModal onAccessibilityEscape={close} style={{
              backgroundColor: colours.elevated, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
              boxShadow: scheme === 'light' ? shadow.overlay : undefined, maxHeight: '95%',
            }}>
              <View style={{ alignItems: 'center', paddingTop: space[2] }}>
                <View style={{ width: size.controlSm, height: space[1], borderRadius: radius.full, backgroundColor: colours.interactiveBoundary }} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space[4], paddingVertical: space[2], gap: space[2] }}>
                <Text accessibilityRole="header" style={{ ...type.title3, color: colours.text, flex: 1 }}>{label}</Text>
                <Button compact label="×" accessibleLabel={closeLabel} onPress={close} />
              </View>
              {children(close)}
            </SafeAreaView>
          </KeyboardAvoidingView>
        </Modal>
      )}
    </>
  );
  return inline ? control : <FieldFrame label={label} error={error} hint={hint}>{control}</FieldFrame>;
}
