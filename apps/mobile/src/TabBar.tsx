import { size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { currentItem, navItems } from '@jeeker/shared';
import { usePathname, useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from './Icon';
import { useMe } from './me';
import { useTheme } from './signin/ui';

export default function TabBar() {
  const { side } = useMe();
  const pathname = usePathname();
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const { colours } = useTheme();
  const [typing, setTyping] = useState(false);
  // Android moves the bar up onto the keyboard. On iOS the keyboard covers it.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const shown = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setTyping(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  if (!side || typing) return null;
  const current = currentItem(pathname, side, true);
  // React Native passes `tablist` and `tab` on to Android only. iOS wants a tab bar with buttons inside it,
  // and `collapsable={false}` keeps them inside.
  const ios = Platform.OS === 'ios';
  return (
    <View collapsable={false} accessibilityRole={ios ? 'tabbar' : 'tablist'} style={{
      flexDirection: 'row', paddingBottom: bottom, backgroundColor: colours.canvas,
      borderTopWidth: StyleSheet.hairlineWidth, borderColor: colours.border,
    }}>
      {navItems[side].filter((item) => item.tab).map((item) => {
        const selected = item.href === current;
        const label = en.nav[item.tabText ?? item.text];
        const colour = selected ? colours.link : colours.textSecondary;
        return (
          <Pressable key={item.href} accessibilityRole={ios ? 'button' : 'tab'} accessibilityLabel={label} accessibilityState={{ selected }}
            onPress={() => router.navigate(item.href as Href)}
            style={{ flex: 1, minWidth: size.touchMin, minHeight: size.tabBar, alignItems: 'center', justifyContent: 'center', gap: space[1] / 2 }}>
            <Icon name={item.icon} colour={colour} filled={selected} />
            <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}
              style={{ ...type.caption, fontWeight: '600', alignSelf: 'stretch', textAlign: 'center', color: colour }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
