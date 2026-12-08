import { motion, size, themes } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View, useColorScheme } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from 'react-native-svg';

// Geometry from docs/brand/logo-mark-light.svg and logo-mark-dark.svg.
const letter = 'M59 49V57Q59 66 50 66H48';
const handle = 'M92 92L103 103';
const zoom = 'translate(80 80) scale(1.3) translate(-57 -42)';
const mark = { width: size.startupMark, height: size.startupMark, viewBox: '0 0 120 120' };

export default function StartupScreen() {
  const colours = themes[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const [reducedMotion, setReducedMotion] = useState(true);
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let current = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      current = false;
      setReducedMotion(enabled);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (current) setReducedMotion(enabled);
    }).catch(() => {
      // Keep the still mark if the system preference is unavailable.
    });
    return () => {
      current = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (reducedMotion) return;

    const loop = Animated.loop(Animated.timing(progress, {
      toValue: 1,
      duration: motion.startup,
      easing: Easing.linear,
      useNativeDriver: true,
      isInteraction: false,
    }));
    loop.start();
    return () => loop.stop();
  }, [progress, reducedMotion]);

  // Match the web keyframes. All moving layers use native view transforms or opacity.
  const wink = progress.interpolate({
    inputRange: [0, .07, .12, .19, .42, .49, .57, 1],
    outputRange: [1, 1, 0, 1, 1, 0, 1, 1],
  });
  const lensTimes = [0, .19, .43, .57, .81, .90, 1];
  const translateX = progress.interpolate({ inputRange: lensTimes, outputRange: [0, 0, -23, -23, 3, -1, 0] });
  const translateY = progress.interpolate({ inputRange: lensTimes, outputRange: [0, 0, -38, -38, 4, -2, 0] });
  const glass = progress.interpolate({
    inputRange: [0, .35, .43, .57, .66, 1],
    outputRange: [0, 0, 1, 1, 0, 0],
  });

  return (
    <View
      accessible
      accessibilityLabel={en.startupLoading}
      style={[styles.screen, { backgroundColor: colours.canvas }]}
    >
      <View>
        <Svg {...mark}>
          <Rect width="120" height="120" rx="30" fill={colours.action} />
          <Rect x="22" y="26" width="46" height="62" rx="11" fill={colours.onAction} opacity=".38" transform="rotate(-12 45 57)" />
          <Rect x="36" y="20" width="46" height="62" rx="11" fill={colours.onAction} />
          <Path d={letter} fill="none" stroke={colours.action} strokeWidth="7.5" strokeLinecap="round" />
        </Svg>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: reducedMotion ? 1 : wink }]}>
          <Svg {...mark}>
            <Circle cx="59" cy="36" r="5.5" fill={colours.action} />
          </Svg>
        </Animated.View>
        <Animated.View style={[
          StyleSheet.absoluteFill,
          !reducedMotion && { transform: [{ translateX }, { translateY }] },
        ]}>
          <Svg {...mark}>
            <Circle cx="80" cy="80" r="20" fill={colours.action} />
            <Path d={handle} stroke={colours.action} strokeWidth="15" strokeLinecap="round" />
            <Circle cx="80" cy="80" r="13" fill="none" stroke={colours.onAction} strokeWidth="7" />
            <Path d={handle} stroke={colours.onAction} strokeWidth="8" strokeLinecap="round" />
          </Svg>
          {!reducedMotion && (
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: glass }]}>
              <Svg {...mark}>
                <Defs>
                  <ClipPath id="glass">
                    <Circle cx="80" cy="80" r="9.5" />
                  </ClipPath>
                </Defs>
                <G clipPath="url(#glass)">
                  <Circle cx="80" cy="80" r="9.5" fill={colours.onAction} />
                  <G transform={zoom}>
                    <Path d={letter} fill="none" stroke={colours.action} strokeWidth="7.5" strokeLinecap="round" />
                  </G>
                </G>
              </Svg>
              <Animated.View style={[StyleSheet.absoluteFill, { opacity: wink }]}>
                <Svg {...mark}>
                  <Defs>
                    <ClipPath id="glass-dot">
                      <Circle cx="80" cy="80" r="9.5" />
                    </ClipPath>
                  </Defs>
                  <G clipPath="url(#glass-dot)">
                    <G transform={zoom}>
                      <Circle cx="59" cy="36" r="5.5" fill={colours.action} />
                    </G>
                  </G>
                </Svg>
              </Animated.View>
            </Animated.View>
          )}
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
