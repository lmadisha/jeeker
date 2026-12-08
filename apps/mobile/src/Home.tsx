import { fontFamily, radius, size, space, themes, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { StatusBar, Text, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function Home() {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const colours = themes[scheme];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colours.canvas, padding: size.screenMargin }}>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
      <View style={{ backgroundColor: colours.surface, padding: space[4], borderRadius: radius.md }}>
        <Text
          accessibilityRole="header"
          style={{ ...type.title1, fontFamily: fontFamily.text, color: colours.text }}
        >
          {en.appName}
        </Text>
      </View>
    </SafeAreaView>
  );
}
