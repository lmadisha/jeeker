import { cssColour, fontFamily, motion, radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import type { Metadata } from 'next';
import type { CSSProperties, ReactNode } from 'react';

import AccountDeletionGate from '../src/AccountDeletionGate';
import AppShell from '../src/AppShell';
import { ConnectionNotice } from '../src/components/ScreenState';
import { MeProvider } from '../src/me';
import { SessionProvider } from '../src/session';
import StartupScreen from '../src/StartupScreen';
import '../src/signin/signin.css';
import '../src/startup-screen.css';
import '../src/app-shell.css';

export const metadata: Metadata = { title: { template: `%s · ${en.appName}`, default: en.appName } };

/** The token values that app-shell.css reads. */
const menuTokens = {
  ...Object.fromEntries((['canvas', 'surface', 'elevated', 'text', 'textSecondary', 'border', 'borderStrong', 'interactiveBoundary', 'action', 'onAction', 'link', 'selected', 'onSelected', 'clear'] as const)
    .map((role) => [`--jk-${role.replace(/[A-Z]/g, (l) => `-${l.toLowerCase()}`)}`, cssColour(role)])),
  ...Object.fromEntries(([['caption', type.caption], ['label', type.label], ['button', type.button], ['row', type.title3]] as const)
    .flatMap(([name, t]) => [[`--jk-${name}-size`, `${t.fontSize / 16}rem`], [`--jk-${name}-line`, `${t.lineHeight / 16}rem`]])),
  ...Object.fromEntries(([1, 2, 3, 4, 5, 6, 8] as const).map((step) => [`--jk-space-${step}`, `${space[step]}px`])),
  '--jk-screen-margin': `${size.screenMargin}px`,
  '--jk-form-max': `${size.formMax}px`,
  '--jk-context-column': `${size.contextColumn}px`,
  '--jk-radius-md': `${radius.md}px`,
  '--jk-radius-full': `${radius.full}px`,
  '--jk-control-md': `${size.controlMd}px`,
  '--jk-control-lg': `${size.controlLg}px`,
  '--jk-tab-bar': `${size.tabBar}px`,
  '--jk-nav-rail': `${size.navRail}px`,
  '--jk-nav-sidebar': `${size.navSidebar}px`,
  '--jk-feed-max': `${size.feedMax}px`,
  '--jk-content-max': `${size.contentMax}px`,
  '--jk-display': fontFamily.displayWeb,
  '--jk-motion-fast': `${motion.fast}ms`,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      style={{
        colorScheme: 'light dark',
        backgroundColor: cssColour('canvas'),
        color: cssColour('text'),
        accentColor: cssColour('action'),
        fontFamily: fontFamily.textWeb,
        '--jk-touch-min': `${size.touchMin}px`,
        '--jk-focus': cssColour('focus'),
        '--jk-action-hover': cssColour('actionHover'),
        '--jk-placeholder': cssColour('textSecondary'),
        ...menuTokens,
      } as CSSProperties}
    >
      <body style={{ margin: 'unset' }}>
        <StartupScreen />
        <SessionProvider><MeProvider><AccountDeletionGate><AppShell><ConnectionNotice />{children}</AppShell></AccountDeletionGate></MeProvider></SessionProvider>
      </body>
    </html>
  );
}
