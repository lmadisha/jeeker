import { cssColour, fontFamily, size } from '@jeeker/design-tokens';
import type { CSSProperties } from 'react';

/** What every document of the web app puts on <html>. */
export const documentTheme = {
  colorScheme: 'light dark',
  backgroundColor: cssColour('canvas'),
  color: cssColour('text'),
  accentColor: cssColour('action'),
  fontFamily: fontFamily.textWeb,
  '--jk-touch-min': `${size.touchMin}px`,
  '--jk-focus': cssColour('focus'),
  '--jk-action-hover': cssColour('actionHover'),
  '--jk-placeholder': cssColour('textSecondary'),
} as CSSProperties;
